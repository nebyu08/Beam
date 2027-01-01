'use client';

import React, { useEffect, useState } from 'react';
import { Book } from '@/lib/types';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface BookDetailsModalProps {
  isOpen: boolean;
  book: Book | null;
  countryName?: string;
  onClose: () => void;
  onNextBook?: () => void;
  onPrevBook?: () => void;
}

function yearLabel(year: number) {
  if (!year) return '';
  if (year < 0) return `${Math.abs(year)} BCE`;
  return String(year);
}

export default function BookDetailsModal({
  isOpen,
  book,
  countryName,
  onClose,
  onNextBook,
  onPrevBook,
}: BookDetailsModalProps) {
  const [coverFailureId, setCoverFailureId] = useState<number | null>(null);
  const [fetchedDetail, setFetchedDetail] = useState<{ id: number; text: string } | null>(null);

  useEffect(() => {
    const existing = book?.description?.trim();
    if (!book || !isOpen || existing) return;

    const controller = new AbortController();
    const bookId = book.id;
    const query = [book.title, book.author].filter(Boolean).join(' ');

    const run = async () => {
      try {
        const searchUrl = `https://openlibrary.org/search.json?${new URLSearchParams({
          q: query,
          limit: '1',
          fields: 'key,first_sentence',
        })}`;
        const search = await fetch(searchUrl, { signal: controller.signal });
        const found = await search.json();
        const doc = found?.docs?.[0];
        const sentence = doc?.first_sentence;
        const fromSearch = Array.isArray(sentence) ? sentence[0] : typeof sentence === 'string' ? sentence : '';
        const key = doc?.key as string | undefined;
        if (!key) {
          setFetchedDetail({ id: bookId, text: typeof fromSearch === 'string' ? fromSearch : '' });
          return;
        }
        const work = await fetch(`https://openlibrary.org${key}.json`, { signal: controller.signal });
        const record = await work.json();
        const raw = record?.description;
        const text = typeof raw === 'string' ? raw : raw?.value;
        const clean = typeof text === 'string' ? text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
        setFetchedDetail({ id: bookId, text: clean || (typeof fromSearch === 'string' ? fromSearch : '') });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setFetchedDetail({ id: bookId, text: '' });
      }
    };

    void run();
    return () => controller.abort();
  }, [book, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const typing =
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA';
      if (typing) return;

      if (e.key === 'ArrowRight' && onNextBook) {
        e.preventDefault();
        onNextBook();
      } else if (e.key === 'ArrowLeft' && onPrevBook) {
        e.preventDefault();
        onPrevBook();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onNextBook, onPrevBook]);

  if (!isOpen || !book) return null;

  const coverSrc = book.cover || book.cover_url;
  const coverFailed = coverFailureId === book.id;
  const year = yearLabel(book.year);
  const savedDetail = book.description?.trim() || '';
  const loadedDetail = fetchedDetail?.id === book.id ? fetchedDetail.text : '';
  const detail = savedDetail || loadedDetail;
  const detailLoading = !savedDetail && fetchedDetail?.id !== book.id;

  const score = Math.round(book.rating ?? 0);
  const tags = [...new Set([book.genre, ...(book.genres ?? [])])].filter(Boolean).slice(0, 4);

  return (
    <aside
      aria-label="Book details"
      className="details-panel fixed inset-x-3 bottom-3 z-[90] flex max-h-[52vh] flex-col overflow-hidden rounded-2xl border border-white/20 bg-[#07090d] text-white shadow-[0_24px_70px_rgba(0,0,0,0.75)] md:inset-x-auto md:bottom-auto md:left-6 md:top-20 md:max-h-[calc(100vh-7rem)] md:w-[min(36vw,540px)] md:min-w-[400px]"
    >
      {/* The cover itself is the card, seen through dark glass. */}
      {coverSrc && !coverFailed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={book.id}
          src={coverSrc}
          alt=""
          aria-hidden="true"
          onError={() => setCoverFailureId(book.id)}
          className="pointer-events-none absolute inset-0 h-full w-full scale-105 object-cover blur-[4px] saturate-150"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(160deg,rgba(7,9,13,0.62),rgba(7,9,13,0.74)_55%,rgba(7,9,13,0.82))]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[linear-gradient(135deg,rgba(255,255,255,0.16),transparent_38%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),inset_0_0_24px_rgba(255,255,255,0.06)]"
      />

      <div className="relative flex min-h-0 flex-1 flex-col p-5 md:p-7">
        <div className="flex items-start gap-5">
          <div className="min-w-0 flex-1" aria-live="polite">
            <h2 className="line-clamp-4 text-balance text-xl font-bold leading-[1.15] tracking-tight md:text-[2rem]">
              {book.title}
              {year && <span className="font-light text-zinc-300"> ({year})</span>}
            </h2>
            <p className="mt-2 text-sm text-zinc-200 md:text-base">
              {book.author}
              {countryName && <span className="text-zinc-300"> · {countryName}</span>}
            </p>
          </div>
          {score > 0 && <ScoreRing score={score} />}
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
        {book.tagline && <p className="text-sm italic text-zinc-300 md:text-base">{book.tagline}</p>}

        {tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {tags.map((tag) => (
              <span key={tag} className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-black">
                {tag}
              </span>
            ))}
          </div>
        )}

        <div className="mt-4 text-pretty text-sm leading-relaxed text-zinc-100 md:mt-7 md:text-base">
          {detailLoading ? (
            <div className="animate-pulse space-y-2 py-1">
              <div className="h-3 w-3/4 rounded bg-white/15" />
              <div className="h-3 w-full rounded bg-white/10" />
              <div className="h-3 w-5/6 rounded bg-white/10" />
            </div>
          ) : (
            <p>
              {detail ||
                `${book.title} is a celebrated work of ${book.genre || 'literature'} written by ${book.author}${
                  year ? ` in ${year}` : ''
                }${countryName ? `, representing ${countryName}` : ''}.`}
            </p>
          )}
        </div>

        </div>

        <div className="mt-5 flex items-center gap-2">
          {book.openlibrary_url && (
            <a href={book.openlibrary_url} target="_blank" rel="noopener noreferrer" className={`${BUTTON} px-3`}>
              Read online
            </a>
          )}
          {onPrevBook && (
            <button type="button" onClick={onPrevBook} aria-label="Previous book" className={`${BUTTON} w-9`}>
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
          {onNextBook && (
            <button type="button" onClick={onNextBook} aria-label="Next book" className={`${BUTTON} w-9`}>
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
          <button type="button" onClick={onClose} className={`${BUTTON} ml-auto px-4 md:px-10`}>
            Close
          </button>
        </div>
      </div>
    </aside>
  );
}

const BUTTON =
  'inline-flex h-9 items-center justify-center rounded-md border border-white/80 text-sm font-medium text-white transition-colors hover:bg-white hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

function ScoreRing({ score }: { score: number }) {
  const circumference = 2 * Math.PI * 21;
  return (
    <div className="relative h-12 w-12 shrink-0" role="img" aria-label={`Score ${score} percent`}>
      <svg viewBox="0 0 48 48" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="3.5" className="text-white/20" />
        <circle
          cx="24"
          cy="24"
          r="21"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeDasharray={`${(circumference * Math.min(score, 100)) / 100} ${circumference}`}
        />
      </svg>
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-sm tabular-nums">
        {score}
        <span className="text-[8px]">%</span>
      </span>
    </div>
  );
}
