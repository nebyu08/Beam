'use client';

import React, { useEffect, useRef, useState } from 'react';
import { GeoBook } from '@/lib/geo-types';

interface WaveFieldProps {
  books: GeoBook[];
  label: string;
  /** The book whose details are showing. The lens flies to it and swells. */
  openId?: number | null;
  onSelect?: (book: GeoBook) => void;
  onUnavailable?: () => void;
}

/** Cover height over width. Distances are measured with y divided by this. */
const ASPECT = 1.5;
/** From this many books on, one copy of each fills the screen. */
const LARGE_SHELF = 900;
/** A country's shelf repeats just enough to fill the screen with readable covers. */
const MIN_CELLS = 180;
const MIN_PITCH = 8;
/** Full-size covers kept on the GPU for the cells inside the lens. */
const POOL_LAYERS = 48;
const POOL_W = 400;
const POOL_H = 600;
/** Cells this close to the focus (in cells) get a full-size cover. */
const POOL_RADIUS = 2.9;
const ID_RANGE = 16384;
const THUMB_LOADS = 32;
const POOL_LOADS = 8;
const DRAG_PX_PER_CELL = 40;
/** From this width the details panel sits beside the open cover, not below it. */
const WIDE_PX = 768;

/** Small covers packed by scripts/build_cover_sheets.py. */
interface CoverSheets {
  cellW: number;
  cellH: number;
  cols: number;
  perSheet: number;
  sheets: string[];
  covers: string[];
}

const VERT = `#version 300 es
uniform vec2 uResolution;
out vec2 vPx;
void main() {
  vec2 clip = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  vec2 uv = clip * 0.5 + 0.5;
  vPx = vec2(uv.x, 1.0 - uv.y) * uResolution;
}`;

// Original weighted Voronoi with a fisheye lens. nothing-to-watch's shaders are
// CC-BY-NC-SA and are not used here.
//
// Cells sit on a regular grid and the CPU pushes them away from the focus. Each
// pixel undoes that push to find its grid cell, walks to the nearest displaced
// site, then measures its distance to the surrounding borders.
const FRAG = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPx;
out vec4 fragColor;

uniform vec2 uLens;
uniform float uPush;
uniform float uReach;
uniform float uPitch;
uniform vec2 uOrigin;
uniform ivec2 uWindow;
uniform vec2 uGrid;
uniform vec2 uThumb;
uniform float uDim;
uniform float uGap;
uniform highp sampler2D uSites;
uniform highp sampler2DArray uCovers;
uniform highp sampler2DArray uPool;

const float ASPECT = 1.5;
const vec2 METRIC = vec2(1.0, 1.0 / ASPECT);

// Keep in step with lensPush() and lensStretch() below.
float unlens(vec2 d) {
  float hi = length(d * METRIC);
  float lo = 0.0;
  for (int i = 0; i < 13; i++) {
    float r = (lo + hi) * 0.5;
    float n = r / uPitch;
    float q = r / uReach;
    float push = uPush * (1.0 - exp(-0.85 * n)) / (1.0 + q * q);
    float stretch = 1.1 + 0.42 * exp(-n * n / 9.0);
    vec2 e = d / vec2(r + push, ASPECT * r + stretch * push);
    if (dot(e, e) > 1.0) lo = r; else hi = r;
  }
  return (lo + hi) * 0.5;
}

vec4 siteAt(ivec2 c) {
  return texelFetch(uSites, clamp(c, ivec2(0), uWindow - 1), 0);
}

vec3 thumbAt(int id, vec2 uv) {
  int cols = int(uGrid.x);
  int per = cols * int(uGrid.y);
  int local = id % per;
  vec2 slot = vec2(float(local % cols), float(local / cols));
  vec2 inset = 0.75 / uThumb;
  uv = clamp(uv, inset, 1.0 - inset);
  return texture(uCovers, vec3((slot + uv) / uGrid, float(id / per))).rgb;
}

void main() {
  vec2 d = vPx - uLens;
  float r = unlens(d);
  float n = r / uPitch;
  float q = r / uReach;
  float push = uPush * (1.0 - exp(-0.85 * n)) / (1.0 + q * q);
  float stretch = 1.1 + 0.42 * exp(-n * n / 9.0);
  vec2 dir = d / max(vec2(r + push, ASPECT * r + stretch * push), vec2(0.0001));
  vec2 rest = uLens + dir * vec2(r, ASPECT * r);
  ivec2 best = ivec2(floor((rest - uOrigin) / vec2(uPitch, uPitch * ASPECT) + 0.5));

  vec2 p = vPx * METRIC;
  vec4 site = siteAt(best);
  float bestD = dot(p - site.xy, p - site.xy) - site.z;
  for (int step = 0; step < 7; step++) {
    ivec2 from = best;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        if (x == 0 && y == 0) continue;
        vec4 s = siteAt(from + ivec2(x, y));
        float dist = dot(p - s.xy, p - s.xy) - s.z;
        if (dist < bestD) { bestD = dist; best = from + ivec2(x, y); site = s; }
      }
    }
    if (best == from) break;
  }

  // Half the narrowest and widest span of the cell.
  float inner = 1e9;
  float outer = 0.0;
  float edges[24];
  int k = 0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      if (x == 0 && y == 0) continue;
      vec4 s = siteAt(best + ivec2(x, y));
      float span = max(distance(s.xy, site.xy), 0.001);
      float half_ = (span * span + site.z - s.z) / (2.0 * span);
      inner = min(inner, half_);
      if (abs(x) + abs(y) == 1) outer = max(outer, half_);
      edges[k++] = (dot(p - s.xy, p - s.xy) - s.z - bestD) / (2.0 * span);
    }
  }
  inner = max(inner, 0.5);
  outer = max(outer, inner);

  // Circular smooth-min of the border distances gives true rounded corners.
  float gap = min(inner * 0.26, uGap);
  float radius = (inner - gap) * 0.58;
  // Only the two closest borders meet at a corner; adding more makes ovals.
  vec2 corner = vec2(0.0);
  float nearest = 1e9;
  for (int i = 0; i < 24; i++) {
    float e = edges[i] - gap;
    nearest = min(nearest, e);
    float c = max(radius - e, 0.0);
    if (c > corner.x) corner = vec2(c, corner.x);
    else corner.y = max(corner.y, c);
  }
  float border = corner.x > 0.0 ? radius - length(corner) : nearest;
  float mask = smoothstep(-0.7, 0.9, border);

  vec2 uv = (p - site.xy) / (2.0 * outer * 1.03) + 0.5;
  // Stretched cells can reach past their cover; mirror it rather than smear the edge.
  uv = 1.0 - abs(1.0 - abs(uv));
  int packed = int(site.w + 0.5);
  int id = packed % ${ID_RANGE};
  int layer = packed / ${ID_RANGE} - 1;
  vec3 color;
  if (layer >= 0) {
    color = texture(uPool, vec3(clamp(uv, 0.003, 0.997), float(layer))).rgb;
  } else {
    // Resting cells shrink the thumbnail, so average a few taps.
    vec2 t = vec2(0.25) / (2.0 * outer);
    color = 0.25 * (thumbAt(id, uv + t) + thumbAt(id, uv - t) +
      thumbAt(id, uv + vec2(t.x, -t.y)) + thumbAt(id, uv + vec2(-t.x, t.y)));
  }

  float away = length(d) / max(uReach, 1.0);
  float light = mix(uDim, 1.0, exp(-away * away * 1.1));
  fragColor = vec4(color * mask * light, 1.0);
}`;

function lensPush(r: number, pitch: number, push: number, reach: number) {
  const q = r / reach;
  return (push * (1 - Math.exp((-0.85 * r) / pitch))) / (1 + q * q);
}

/** The lens is cover-shaped at its centre and relaxes to a circle at the rim. */
function lensStretch(r: number, pitch: number) {
  const n = r / pitch;
  return 1.1 + 0.42 * Math.exp((-n * n) / 9);
}

/** "https://covers.openlibrary.org/b/id/123-M.jpg" becomes "id/123". */
function coverKey(url: string) {
  return url.replace(/^.*\/b\//, '').replace(/-[SML]\.\w+$/, '');
}

async function fetchCoverSheets() {
  const response = await fetch('/cover-sheets/sheets.json');
  if (!response.ok) throw new Error(`Cover sheets: ${response.status}`);
  const manifest: CoverSheets = await response.json();
  const images = await Promise.all(
    manifest.sheets.map(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return image;
    }),
  );
  return { manifest, images };
}

/** The shortest way round from one wrapped position to another. */
function shortest(delta: number, size: number) {
  const ahead = mod(delta, size);
  return ahead > size / 2 ? ahead - size : ahead;
}

function mod(value: number, size: number) {
  return ((value % size) + size) % size;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error(gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function jacketHue(title: string) {
  let hash = 0;
  for (const char of title) hash = (hash * 33 + char.charCodeAt(0)) % 360;
  return hash;
}

function sharperCover(url: string) {
  return url.replace(/-[MS]\.(jpe?g|png|webp)$/i, '-L.$1');
}

function thumbCover(url: string) {
  return url.replace(/-[ML]\.(jpe?g|png|webp)$/i, '-S.$1');
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, limit: number) {
  const words = (text.trim() || 'Untitled').split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
    if (lines.length >= limit) break;
  }
  if (line && lines.length < limit) lines.push(line);
  return lines;
}

function paintJacket(
  ctx: CanvasRenderingContext2D,
  book: GeoBook,
  cellW: number,
  cellH: number,
  fontFamily: string,
) {
  const hue = jacketHue(book.title || book.author || 'book');
  ctx.fillStyle = `hsl(${hue} 10% 16%)`;
  ctx.fillRect(0, 0, cellW, cellH);
  const wash = ctx.createLinearGradient(0, 0, cellW, cellH);
  wash.addColorStop(0, `hsl(${hue} 14% 26%)`);
  wash.addColorStop(1, `hsl(${(hue + 18) % 360} 10% 10%)`);
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, cellW, cellH);

  if (cellH < 90) return;

  const pad = Math.round(cellW * 0.18);
  const maxWidth = cellW - pad * 2;
  let size = Math.round(cellW * 0.13);
  ctx.fillStyle = '#f4f1ea';
  ctx.textBaseline = 'top';
  let lines: string[] = [];
  while (size >= 12) {
    ctx.font = `600 ${size}px ${fontFamily}`;
    lines = wrapLines(ctx, book.title || 'Untitled', maxWidth, 5);
    const widest = Math.max(...(book.title || 'Untitled').split(/\s+/).map((word) => ctx.measureText(word).width), 0);
    if (widest <= maxWidth && lines.length <= 4) break;
    size -= 2;
  }
  const lineHeight = Math.round(size * 1.18);
  const authorSize = Math.max(12, Math.round(cellW * 0.07));
  ctx.font = `500 ${authorSize}px ${fontFamily}`;
  const author = wrapLines(ctx, book.author || 'Unknown author', maxWidth, 2);
  const authorHeight = Math.round(authorSize * 1.25);
  const block = lines.length * lineHeight + Math.round(cellH * 0.05) + author.length * authorHeight;
  let cursor = Math.max(pad, Math.round((cellH - block) / 2));
  ctx.font = `600 ${size}px ${fontFamily}`;
  ctx.fillStyle = '#f4f1ea';
  for (const line of lines) {
    ctx.fillText(line, pad, cursor);
    cursor += lineHeight;
  }
  cursor += Math.round(cellH * 0.05);
  ctx.font = `500 ${authorSize}px ${fontFamily}`;
  ctx.fillStyle = '#efeae2';
  for (const line of author) {
    ctx.fillText(line, pad, cursor);
    cursor += authorHeight;
  }
}

function paintPhoto(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource & { width: number; height: number },
  cellW: number,
  cellH: number,
) {
  const ratio = image.width / Math.max(image.height, 1);
  const cellRatio = cellW / cellH;
  let dw: number;
  let dh: number;
  if (ratio > cellRatio) {
    dh = cellH;
    dw = cellH * ratio;
  } else {
    dw = cellW;
    dh = cellW / ratio;
  }
  ctx.fillStyle = '#121214';
  ctx.fillRect(0, 0, cellW, cellH);
  ctx.drawImage(image, (cellW - dw) / 2, (cellH - dh) / 2, dw, dh);
}

function slotOf(index: number, cols: number, per: number) {
  const layer = Math.floor(index / per);
  const local = index - layer * per;
  return { layer, col: local % cols, row: Math.floor(local / cols) };
}

function yearLabel(year: number) {
  if (!year) return '';
  return year < 0 ? `${Math.abs(year)} BCE` : String(year);
}

/** An endless grid of cells. Large libraries read row by row; small ones repeat. */
function createShelf(count: number, aspect: number) {
  const cells = count >= LARGE_SHELF ? count : Math.max(count * 2, MIN_CELLS);
  if (count >= LARGE_SHELF) {
    const cols = Math.max(1, Math.round(Math.sqrt(cells * aspect * ASPECT)));
    const rows = Math.ceil(count / cols);
    return {
      cells,
      bookAt: (col: number, row: number) => (mod(row, rows) * cols + mod(col, cols)) % count,
      /** The copy of a book nearest to a cell. */
      locate: (id: number, col: number, row: number) => ({
        col: col + shortest((id % cols) - col, cols),
        row: row + shortest(Math.floor(id / cols) - row, rows),
      }),
    };
  }
  // Shift each row so copies of a book land far apart.
  const stride = Math.max(1, Math.round(count * 0.382));
  const bookAt = (col: number, row: number) => mod(col + row * stride, count);
  return {
    cells,
    bookAt,
    locate: (id: number, col: number, row: number) => {
      let best = { col, row };
      let bestDist = Infinity;
      for (let dy = -3; dy <= 3; dy += 1) {
        const dx = shortest(id - bookAt(col, row + dy), count);
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) {
          bestDist = dist;
          best = { col: col + dx, row: row + dy };
        }
      }
      return best;
    },
  };
}

export default function WaveField({
  books,
  label,
  openId = null,
  onSelect,
  onUnavailable,
}: WaveFieldProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const captionRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelect);
  const onUnavailableRef = useRef(onUnavailable);
  const openIdRef = useRef(openId);
  const [focused, setFocused] = useState<GeoBook | null>(books[0] ?? null);

  useEffect(() => {
    onSelectRef.current = onSelect;
    onUnavailableRef.current = onUnavailable;
    openIdRef.current = openId;
  });

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    const count = books.length;
    if (!root || !canvas || count === 0) return;

    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    const vertex = gl && compile(gl, gl.VERTEX_SHADER, VERT);
    const fragment = gl && compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const program = gl?.createProgram();
    if (!gl || !vertex || !fragment || !program) {
      onUnavailableRef.current?.();
      return;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      onUnavailableRef.current?.();
      return;
    }
    gl.useProgram(program);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const at = (name: string) => gl.getUniformLocation(program, name);
    const uniforms = {
      resolution: at('uResolution'),
      lens: at('uLens'),
      push: at('uPush'),
      reach: at('uReach'),
      pitch: at('uPitch'),
      origin: at('uOrigin'),
      window: at('uWindow'),
      gap: at('uGap'),
    };

    // --- Textures ---
    const thumb = count >= LARGE_SHELF ? { w: 32, h: 48 } : { w: 128, h: 192 };
    const sheet = 2048;
    const gridCols = Math.floor(sheet / thumb.w);
    const gridRows = Math.min(Math.floor(sheet / thumb.h), Math.ceil(count / gridCols));
    const perLayer = gridCols * gridRows;
    const siteTex = gl.createTexture();
    const coverTex = gl.createTexture();
    const poolTex = gl.createTexture();

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, siteTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const allocArray = (unit: number, texture: WebGLTexture, w: number, h: number, layers: number, mips: number) => {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, mips, gl.RGBA8, w, h, layers);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    const sheetW = gridCols * thumb.w;
    const sheetH = gridRows * thumb.h;
    const sheetLayers = Math.ceil(count / perLayer);
    allocArray(gl.TEXTURE1, coverTex, sheetW, sheetH, sheetLayers, 1);
    allocArray(gl.TEXTURE2, poolTex, POOL_W, POOL_H, POOL_LAYERS, 1);
    gl.uniform1i(at('uSites'), 0);
    gl.uniform1i(at('uCovers'), 1);
    gl.uniform1i(at('uPool'), 2);
    gl.uniform2f(at('uGrid'), gridCols, gridRows);
    gl.uniform2f(at('uThumb'), thumb.w, thumb.h);
    gl.uniform1f(at('uDim'), count >= LARGE_SHELF ? 0.65 : 0.5);

    const makeContext = (w: number, h: number) => {
      const surface = document.createElement('canvas');
      surface.width = w;
      surface.height = h;
      return surface.getContext('2d')!;
    };
    const thumbCtx = makeContext(thumb.w, thumb.h);
    const poolCtx = makeContext(POOL_W, POOL_H);
    const sheetCtx = makeContext(sheetW, sheetH);
    const fontFamily = getComputedStyle(root).fontFamily || 'sans-serif';

    // Every cell starts as a tinted blank until its cover arrives.
    const paintSheets = (paintCover?: (id: number, x: number, y: number) => void) => {
      gl.activeTexture(gl.TEXTURE1);
      for (let layer = 0; layer < sheetLayers; layer += 1) {
        sheetCtx.clearRect(0, 0, sheetW, sheetH);
        const end = Math.min(count, (layer + 1) * perLayer);
        for (let id = layer * perLayer; id < end; id += 1) {
          const slot = slotOf(id, gridCols, perLayer);
          const x = slot.col * thumb.w;
          const y = slot.row * thumb.h;
          sheetCtx.fillStyle = `hsl(${jacketHue(books[id].title || 'book')} 9% 32%)`;
          sheetCtx.fillRect(x, y, thumb.w, thumb.h);
          paintCover?.(id, x, y);
        }
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, sheetW, sheetH, 1, gl.RGBA, gl.UNSIGNED_BYTE, sheetCtx.canvas);
      }
    };
    paintSheets();

    const uploadThumb = (id: number) => {
      const slot = slotOf(id, gridCols, perLayer);
      gl.activeTexture(gl.TEXTURE1);
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY, 0, slot.col * thumb.w, slot.row * thumb.h, slot.layer,
        thumb.w, thumb.h, 1, gl.RGBA, gl.UNSIGNED_BYTE, thumbCtx.canvas,
      );
    };
    const uploadPool = (layer: number) => {
      gl.activeTexture(gl.TEXTURE2);
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, POOL_W, POOL_H, 1, gl.RGBA, gl.UNSIGNED_BYTE, poolCtx.canvas,
      );
    };

    // --- Cover loading ---
    let alive = true;
    /** Tries each url in turn. Open Library answers a missing cover with a 1px image. */
    const loadCover = (urls: string[], done: (image: HTMLImageElement | null) => void) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.decoding = 'async';
      let attempt = 0;
      const next = () => {
        if (!alive) return;
        if (attempt >= urls.length) {
          done(null);
          return;
        }
        image.src = urls[attempt];
        attempt += 1;
      };
      image.onload = () => {
        if (!alive) return;
        if (image.naturalWidth < 24) next();
        else done(image);
      };
      image.onerror = next;
      next();
    };
    const coverOf = (id: number) => books[id].cover || books[id].cover_url || '';

    const thumbDone = new Uint8Array(count);
    let thumbLoads = 0;
    let thumbsLeft = count;
    // The whole library comes from a few packed sheets. Covers missing from them,
    // and every cover if the sheets fail, load one at a time.
    let sheetsSettled = count < LARGE_SHELF;
    if (!sheetsSettled) {
      fetchCoverSheets()
        .then(({ manifest, images }) => {
          if (!alive) return;
          const slots = new Map(manifest.covers.map((key, slot) => [key, slot]));
          paintSheets((id, x, y) => {
            const slot = slots.get(coverKey(coverOf(id)));
            if (slot === undefined) return;
            const from = slotOf(slot, manifest.cols, manifest.perSheet);
            sheetCtx.drawImage(
              images[from.layer],
              from.col * manifest.cellW, from.row * manifest.cellH, manifest.cellW, manifest.cellH,
              x, y, thumb.w, thumb.h,
            );
            if (!thumbDone[id]) {
              thumbDone[id] = 1;
              thumbsLeft -= 1;
            }
          });
        })
        .catch((error) => console.warn(error))
        .finally(() => {
          sheetsSettled = true;
        });
    }
    const loadThumb = (id: number) => {
      thumbDone[id] = 1;
      const src = coverOf(id);
      if (!src) {
        paintJacket(thumbCtx, books[id], thumb.w, thumb.h, fontFamily);
        uploadThumb(id);
        return;
      }
      thumbLoads += 1;
      const first = count >= LARGE_SHELF ? thumbCover(src) : src;
      loadCover(first === src ? [src] : [first, src], (image) => {
        thumbLoads -= 1;
        if (image) paintPhoto(thumbCtx, image, thumb.w, thumb.h);
        else paintJacket(thumbCtx, books[id], thumb.w, thumb.h, fontFamily);
        uploadThumb(id);
      });
    };

    type PoolEntry = { layer: number; ready: boolean; loaded: boolean; sharp: boolean; used: number };
    const pool = new Map<number, PoolEntry>();
    let poolLoads = 0;
    const loadPool = (id: number, now: number) => {
      const entry = pool.get(id);
      if (entry) {
        entry.used = now;
        return;
      }
      if (poolLoads >= POOL_LOADS) return;
      let layer = pool.size;
      if (pool.size >= POOL_LAYERS) {
        let oldest = -1;
        let oldestUse = now;
        for (const [key, item] of pool) {
          if (item.loaded && item.used < oldestUse) {
            oldest = key;
            oldestUse = item.used;
          }
        }
        if (oldest < 0) return;
        layer = pool.get(oldest)!.layer;
        pool.delete(oldest);
      }
      const fresh: PoolEntry = { layer, ready: false, loaded: false, sharp: false, used: now };
      pool.set(id, fresh);
      const finish = (image: HTMLImageElement | null) => {
        if (image) paintPhoto(poolCtx, image, POOL_W, POOL_H);
        else paintJacket(poolCtx, books[id], POOL_W, POOL_H, fontFamily);
        uploadPool(layer);
        fresh.ready = true;
        fresh.loaded = true;
        if (image) {
          // The big cover also fills in its small dot, without a second request.
          paintPhoto(thumbCtx, image, thumb.w, thumb.h);
          uploadThumb(id);
          if (!thumbDone[id]) {
            thumbDone[id] = 1;
            thumbsLeft -= 1;
          }
        }
      };
      const src = coverOf(id);
      if (!src) {
        finish(null);
        fresh.sharp = true;
        return;
      }
      // Show a printed jacket until the cover arrives, so the title is always readable.
      paintJacket(poolCtx, books[id], POOL_W, POOL_H, fontFamily);
      uploadPool(layer);
      fresh.ready = true;
      poolLoads += 1;
      loadCover([src], (image) => {
        poolLoads -= 1;
        if (!image) fresh.sharp = true;
        finish(image);
      });
    };
    const sharpen = (id: number) => {
      const entry = pool.get(id);
      if (!entry || !entry.loaded || entry.sharp) return;
      entry.sharp = true;
      loadCover([sharperCover(coverOf(id))], (image) => {
        if (!image || pool.get(id) !== entry) return;
        paintPhoto(poolCtx, image, POOL_W, POOL_H);
        uploadPool(entry.layer);
      });
    };

    // --- View and lens state. Positions are device pixels, focus is in cells. ---
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const box = { w: 1, h: 1, dpr: 1, pitch: 16, push: 100, reach: 130 };
    let zoom = 1;
    /** 0 while browsing, 1 while a book is open. */
    let opened = 0;
    const isWide = () => root.clientWidth >= WIDE_PX;
    const measure = () => {
      box.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      box.w = Math.max(1, Math.round(root.clientWidth * box.dpr));
      box.h = Math.max(1, Math.round(root.clientHeight * box.dpr));
      if (canvas.width !== box.w) canvas.width = box.w;
      if (canvas.height !== box.h) canvas.height = box.h;
      box.pitch = Math.max(MIN_PITCH * box.dpr, Math.sqrt((box.w * box.h) / (shelf.cells * ASPECT)));
      const browsing = Math.min(box.w * 0.3, box.h * 0.25) * zoom;
      const reading = isWide() ? Math.min(box.w * 0.42, box.h * 0.64) : Math.min(box.w * 0.62, box.h * 0.34);
      box.push = browsing + (reading - browsing) * opened;
      box.reach = box.push * 1.3;
    };
    const shelf = createShelf(count, root.clientWidth / Math.max(root.clientHeight, 1));
    measure();

    const focus = { col: 0, row: 0 };
    const lens = { col: 0, row: 0, strength: motion.matches ? 1 : 0 };
    const camera = { x: -box.w / 2, y: -box.h * 0.55 };
    const cameraTarget = { ...camera };
    /** Keeps the whole lens on screen with room for the caption above it. */
    const aimCamera = () => {
      const x = focus.col * box.pitch;
      const y = focus.row * box.pitch * ASPECT;
      if (openIdRef.current != null) {
        // Leave room for the details panel: on the left, or below on a phone.
        cameraTarget.x = x - box.w * (isWide() ? 0.63 : 0.5);
        cameraTarget.y = y - box.h * (isWide() ? 0.53 : 0.3);
        return;
      }
      const marginX = Math.min(box.w / 2, box.push * 1.7);
      cameraTarget.x = x - clamp(x - cameraTarget.x, marginX, box.w - marginX);
      cameraTarget.y = y - clamp(y - cameraTarget.y, box.h * 0.52, box.h * 0.6);
    };
    const setFocus = (col: number, row: number) => {
      if (col === focus.col && row === focus.row) return;
      focus.col = col;
      focus.row = row;
      aimCamera();
      setFocused(books[shelf.bookAt(col, row)]);
    };

    const win = { col: 0, row: 0, cols: 0, rows: 0 };
    let sites = new Float32Array(0);
    const layoutSites = (time: number, lensX: number, lensY: number, push: number) => {
      const pitchX = box.pitch;
      const pitchY = box.pitch * ASPECT;
      win.col = Math.floor(camera.x / pitchX) - 3;
      win.row = Math.floor(camera.y / pitchY) - 3;
      const cols = Math.ceil(box.w / pitchX) + 7;
      const rows = Math.ceil(box.h / pitchY) + 7;
      if (cols !== win.cols || rows !== win.rows) {
        win.cols = cols;
        win.rows = rows;
        sites = new Float32Array(cols * rows * 4);
        gl.activeTexture(gl.TEXTURE0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, cols, rows, 0, gl.RGBA, gl.FLOAT, null);
      }
      const sway = motion.matches ? 0 : box.pitch * 0.13;
      const bulk = (push * 0.415) ** 2;
      let offset = 0;
      for (let j = 0; j < rows; j += 1) {
        const row = win.row + j;
        for (let i = 0; i < cols; i += 1) {
          const col = win.col + i;
          const dx = col * pitchX - camera.x - lensX;
          const dy = row * pitchY - camera.y - lensY;
          const my = dy / ASPECT;
          const r = Math.hypot(dx, my);
          const safe = Math.max(r, 0.0001);
          const n = r / pitchX;
          // Push diagonal neighbours a little further so they clear the corners of
          // the focused cover. The shader's walk to the nearest site absorbs this.
          const diagonal = ((2 * dx * my) / (safe * safe)) ** 2;
          const shove =
            lensPush(r, pitchX, push, box.reach) * (1 + (0.24 + 0.2 * opened) * diagonal * Math.exp((-n * n) / 9));
          const calm = sway * Math.min(1, n * 0.25);
          const x = lensX + (dx / safe) * (r + shove) + Math.sin(row * 0.31 + time * 0.7) * calm;
          const y =
            lensY +
            (my / safe) * (ASPECT * r + lensStretch(r, pitchX) * shove) +
            Math.sin(col * 0.19 + row * 0.07 + time * 0.55) * calm * ASPECT;
          const id = shelf.bookAt(col, row);
          const entry = n < POOL_RADIUS + 1.5 ? pool.get(id) : undefined;
          sites[offset] = x;
          sites[offset + 1] = y / ASPECT;
          sites[offset + 2] = bulk * Math.exp(-2 * n);
          sites[offset + 3] = id + (entry?.ready ? (entry.layer + 1) * ID_RANGE : 0);
          offset += 4;
        }
      }
    };

    /** The cell drawn under a pointer. */
    const pick = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const px = ((clientX - rect.left) / rect.width) * box.w;
      const py = (((clientY - rect.top) / rect.height) * box.h) / ASPECT;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < sites.length; i += 4) {
        const dist = (px - sites[i]) ** 2 + (py - sites[i + 1]) ** 2 - sites[i + 2];
        if (dist < bestDist) {
          bestDist = dist;
          best = i / 4;
        }
      }
      return { col: win.col + (best % win.cols), row: win.row + Math.floor(best / win.cols) };
    };

    const openFocused = () => onSelectRef.current?.(books[shelf.bookAt(focus.col, focus.row)]);

    const queueCovers = (now: number) => {
      const centreCol = Math.round(lens.col);
      const centreRow = Math.round(lens.row);
      const reach = Math.ceil(POOL_RADIUS);
      const travelling = Math.hypot(focus.col - lens.col, focus.row - lens.row) > 3;
      if (!travelling) {
        const near: { id: number; dist: number }[] = [];
        for (let y = -reach; y <= reach; y += 1) {
          for (let x = -reach; x <= reach; x += 1) {
            const dist = Math.hypot(x, y);
            if (dist <= POOL_RADIUS) near.push({ id: shelf.bookAt(centreCol + x, centreRow + y), dist });
          }
        }
        near.sort((a, b) => a.dist - b.dist);
        for (const item of near) loadPool(item.id, now);
        sharpen(shelf.bookAt(focus.col, focus.row));
      }
      if (!sheetsSettled || thumbLoads >= THUMB_LOADS || thumbsLeft === 0) return;
      const waiting: { id: number; dist: number }[] = [];
      const seen = new Set<number>();
      for (let j = 0; j < win.rows; j += 1) {
        for (let i = 0; i < win.cols; i += 1) {
          const col = win.col + i;
          const row = win.row + j;
          const id = shelf.bookAt(col, row);
          if (thumbDone[id] || seen.has(id)) continue;
          seen.add(id);
          waiting.push({ id, dist: (col - centreCol) ** 2 + (row - centreRow) ** 2 });
        }
      }
      waiting.sort((a, b) => a.dist - b.dist);
      for (const item of waiting) {
        if (thumbLoads >= THUMB_LOADS) break;
        loadThumb(item.id);
        thumbsLeft -= 1;
      }
    };

    let frame = 0;
    let last = performance.now();
    let nextQueue = 0;
    let lastOpenId: number | null = null;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const ease = (rate: number) => (motion.matches ? 1 : 1 - Math.exp(-dt * rate));

      const openNow = openIdRef.current;
      if (openNow !== lastOpenId) {
        lastOpenId = openNow;
        const id = openNow == null ? -1 : books.findIndex((book) => book.id === openNow);
        if (id >= 0 && shelf.bookAt(focus.col, focus.row) !== id) {
          const cell = shelf.locate(id, focus.col, focus.row);
          setFocus(cell.col, cell.row);
        }
        aimCamera();
      }
      opened += ((openNow == null ? 0 : 1) - opened) * ease(5);
      measure();

      lens.col += (focus.col - lens.col) * ease(6);
      lens.row += (focus.row - lens.row) * ease(6);
      camera.x += (cameraTarget.x - camera.x) * ease(4);
      camera.y += (cameraTarget.y - camera.y) * ease(4);
      // The lens relaxes while it travels and swells again on arrival.
      const away = Math.hypot(focus.col - lens.col, focus.row - lens.row);
      const strength = 1 - 0.6 * Math.min(1, away / 10);
      lens.strength += (strength - lens.strength) * ease(strength < lens.strength ? 9 : 4);

      const lensX = lens.col * box.pitch - camera.x;
      const lensY = lens.row * box.pitch * ASPECT - camera.y;
      const push = box.push * lens.strength;
      layoutSites(now / 1000, lensX, lensY, push);

      gl.activeTexture(gl.TEXTURE0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, win.cols, win.rows, gl.RGBA, gl.FLOAT, sites);
      gl.viewport(0, 0, box.w, box.h);
      gl.uniform2f(uniforms.resolution, box.w, box.h);
      gl.uniform2f(uniforms.lens, lensX, lensY);
      gl.uniform1f(uniforms.push, push);
      gl.uniform1f(uniforms.reach, box.reach);
      gl.uniform1f(uniforms.pitch, box.pitch);
      gl.uniform2f(uniforms.origin, win.col * box.pitch - camera.x, win.row * box.pitch * ASPECT - camera.y);
      gl.uniform2i(uniforms.window, win.cols, win.rows);
      gl.uniform1f(uniforms.gap, 3.5 * box.dpr);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const caption = captionRef.current;
      if (caption) {
        const reachPx = (box.push * 1.45) / box.dpr;
        const cssW = box.w / box.dpr;
        const width = Math.min(caption.offsetWidth, cssW - 32);
        const x = clamp(lensX / box.dpr - reachPx, 16, Math.max(16, cssW - width - 16));
        const y = Math.max(caption.offsetHeight + 72, lensY / box.dpr - reachPx * 0.86);
        caption.style.transform = `translate3d(${x}px, ${y}px, 0) translateY(-100%)`;
        caption.style.opacity = String(clamp((lens.strength - 0.55) / 0.4, 0, 1) * clamp(1 - opened * 4, 0, 1));
      }

      if (now > nextQueue) {
        nextQueue = now + 60;
        queueCovers(now);
      }
    };

    // --- Input ---
    let drag: { id: number; x: number; y: number; col: number; row: number; moved: boolean } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (drag || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, col: focus.col, row: focus.row, moved: false };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.hypot(dx, dy) > 8) drag.moved = true;
      if (!drag.moved) return;
      canvas.style.cursor = 'grabbing';
      setFocus(
        drag.col - Math.round(dx / DRAG_PX_PER_CELL),
        drag.row - Math.round(dy / (DRAG_PX_PER_CELL * ASPECT)),
      );
    };
    const endDrag = () => {
      drag = null;
      canvas.style.cursor = 'pointer';
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      const { moved } = drag;
      endDrag();
      const open = openIdRef.current != null;
      if (!moved) {
        const cell = pick(event.clientX, event.clientY);
        if (cell.col !== focus.col || cell.row !== focus.row) setFocus(cell.col, cell.row);
        else if (!open) openFocused();
      }
      // With details showing, they follow the lens.
      if (open && books[shelf.bookAt(focus.col, focus.row)].id !== openIdRef.current) openFocused();
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (openIdRef.current != null) return;
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      zoom = clamp(zoom * Math.exp(-delta * 0.0008), 0.6, 1.5);
      aimCamera();
    };
    const onKey = (event: KeyboardEvent) => {
      if (openIdRef.current != null) return;
      if (event.target instanceof Element && event.target.closest('button, a, input, textarea')) return;
      if (event.key === 'ArrowRight') setFocus(focus.col + 1, focus.row);
      else if (event.key === 'ArrowLeft') setFocus(focus.col - 1, focus.row);
      else if (event.key === 'ArrowDown') setFocus(focus.col, focus.row + 1);
      else if (event.key === 'ArrowUp') setFocus(focus.col, focus.row - 1);
      else if (event.key === 'Enter') openFocused();
      else return;
      event.preventDefault();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    const observer = new ResizeObserver(() => {
      measure();
      aimCamera();
      // The pitch changed under the camera, so jump rather than sweep the field.
      camera.x = cameraTarget.x;
      camera.y = cameraTarget.y;
    });
    observer.observe(root);
    root.focus({ preventScroll: true });
    frame = requestAnimationFrame(draw);

    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      gl.deleteTexture(siteTex);
      gl.deleteTexture(coverTex);
      gl.deleteTexture(poolTex);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    };
  }, [books]);

  const tags = focused ? [...new Set([focused.genre, ...(focused.genres ?? [])])].filter(Boolean).slice(0, 3) : [];

  return (
    <div
      ref={rootRef}
      className="absolute inset-0 overflow-hidden bg-black outline-none"
      tabIndex={0}
      role="application"
      aria-label={`${label}. Use the arrow keys to move between books and Enter to open one.`}
    >
      <canvas ref={canvasRef} className="block h-full w-full cursor-pointer touch-none" aria-hidden="true" />
      {focused && (
        <div
          ref={captionRef}
          aria-live="polite"
          className="pointer-events-none absolute left-0 top-0 w-max max-w-[min(36rem,calc(100vw-2rem))] opacity-0 [text-shadow:0_0_14px_#000,0_0_5px_#000,0_1px_2px_#000]"
        >
          <div
            aria-hidden="true"
            className="absolute -inset-x-10 -inset-y-6 -z-10 bg-[radial-gradient(closest-side,rgba(0,0,0,0.88),rgba(0,0,0,0.6)_55%,transparent)]"
          />
          <p className="truncate text-sm text-zinc-300">{focused.author}</p>
          <p className="mt-0.5 line-clamp-2 text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl">
            {focused.title}
            {focused.year ? <span className="font-light text-zinc-400"> ({yearLabel(focused.year)})</span> : null}
          </p>
          <div className="mt-2 flex flex-wrap gap-2 [text-shadow:none]">
            {tags.map((tag) => (
              <span key={tag} className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-black">
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
