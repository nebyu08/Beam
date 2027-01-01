"""Pack every small Open Library cover into a few sheets for the library view.

Usage: python3 scripts/build_cover_sheets.py <download-cache-dir>

Writes public/cover-sheets/sheet-N.webp and public/cover-sheets/sheets.json. Re-run it after
covers in public/data/geo-books.json change. Needs Pillow.
"""
import json
import pathlib
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "cover-sheets"
CELL = (32, 48)
COLS, ROWS = 64, 42
PER_SHEET = COLS * ROWS


def fetch(url: str, cache: pathlib.Path):
    small = re.sub(r"-[ML]\.jpg$", "-S.jpg", url)
    path = cache / small.rsplit("/", 1)[1]
    if not path.exists():
        for attempt in range(4):
            try:
                request = urllib.request.Request(small, headers={"User-Agent": "cover-sheet-builder"})
                with urllib.request.urlopen(request, timeout=30) as response:
                    data = response.read(2_000_000)
                path.write_bytes(data)
                break
            except OSError:
                time.sleep(2 * (attempt + 1))
        else:
            return None
    try:
        with Image.open(path) as image:
            # Open Library answers a missing cover with a 1px image.
            if image.width < 24:
                return None
            return ImageOps.fit(image.convert("RGB"), CELL, Image.Resampling.LANCZOS)
    except (OSError, Image.DecompressionBombError):
        return None


def main():
    cache = pathlib.Path(sys.argv[1])
    cache.mkdir(parents=True, exist_ok=True)
    countries = json.loads((ROOT / "public/data/geo-books.json").read_text())
    urls = list(dict.fromkeys(
        url for country in countries for book in country["books"]
        if (url := book.get("cover") or book.get("cover_url"))
        and url.startswith("https://covers.openlibrary.org/")
    ))
    with ThreadPoolExecutor(8) as workers:
        images = list(workers.map(lambda url: fetch(url, cache), urls))
    packed = [(url, image) for url, image in zip(urls, images) if image]

    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("sheet-*.webp"):
        old.unlink()
    sheets = []
    for start in range(0, len(packed), PER_SHEET):
        sheet = Image.new("RGB", (COLS * CELL[0], ROWS * CELL[1]))
        for slot, (_, image) in enumerate(packed[start:start + PER_SHEET]):
            sheet.paste(image, (slot % COLS * CELL[0], slot // COLS * CELL[1]))
        name = f"sheet-{len(sheets)}.webp"
        sheet.save(OUT / name, quality=72, method=6)
        sheets.append(f"/cover-sheets/{name}")
    manifest = {
        "cellW": CELL[0], "cellH": CELL[1], "cols": COLS, "perSheet": PER_SHEET,
        "sheets": sheets,
        # Slot order, by Open Library cover file ("id/123" or "isbn/123").
        "covers": [cover_key(url) for url, _ in packed],
    }
    (OUT / "sheets.json").write_text(json.dumps(manifest, separators=(",", ":")))
    print(f"{len(urls)} covers, {len(packed)} packed, {len(urls) - len(packed)} missing, {len(sheets)} sheets")


def cover_key(url: str):
    return re.sub(r"-[SML]\.jpg$", "", url.split("/b/", 1)[1])


if __name__ == "__main__":
    main()
