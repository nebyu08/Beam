'use client';

import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import WaveField from '@/components/wave-field';
import { GeoBook } from '@/lib/geo-types';

interface CountryViewProps {
  country: {
    name: string;
    books: GeoBook[];
  };
  /** The book whose details are showing, if any. */
  openId?: number | null;
  onBackToGlobe: () => void;
  backLabel?: string;
  onSelectBook?: (book: GeoBook) => void;
}

export default function CountryView({
  country,
  openId = null,
  onBackToGlobe,
  backLabel = 'Back to globe',
  onSelectBook,
}: CountryViewProps) {
  const { name, books } = country;
  const [fieldFailed, setFieldFailed] = useState(false);

  return (
    <div className="absolute inset-0 z-20 overflow-hidden overscroll-none bg-black text-white select-none">
      {fieldFailed ? (
        <CoverGrid books={books} onSelectBook={onSelectBook} />
      ) : (
        <WaveField
          books={books}
          label={name}
          openId={openId}
          onSelect={onSelectBook}
          onUnavailable={() => setFieldFailed(true)}
        />
      )}

      {/* The right side leaves room for the GitHub link, which every view shares. */}
      <header className="pointer-events-none relative z-30 flex items-center justify-between py-4 pl-4 pr-18 sm:py-5 sm:pl-6 sm:pr-20">
        <button
          type="button"
          onClick={onBackToGlobe}
          className="group pointer-events-auto inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-white px-4 py-2 text-xs font-semibold text-black transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-95 sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" />
          <span>{backLabel}</span>
          <kbd className="hidden rounded-md border border-zinc-300 bg-zinc-200 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-zinc-800 sm:inline-block">
            Esc
          </kbd>
        </button>

        <p className="hidden rounded-full border border-white/10 bg-zinc-900/85 px-4 py-2 text-xs text-zinc-300 sm:block">
          <span className="font-semibold text-white">{name}</span> · {books.length.toLocaleString('en')} titles
        </p>
      </header>
    </div>
  );
}

/** Plain covers for browsers without WebGL 2. */
function CoverGrid({ books, onSelectBook }: { books: GeoBook[]; onSelectBook?: (book: GeoBook) => void }) {
  return (
    <div className="absolute inset-0 grid auto-rows-max grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3 overflow-y-auto px-4 pb-8 pt-20 sm:px-6">
      {books.map((book) => (
        <button
          key={book.id}
          type="button"
          onClick={() => onSelectBook?.(book)}
          className="relative aspect-[2/3] overflow-hidden rounded-lg bg-zinc-900 p-3 text-left text-xs font-semibold [content-visibility:auto]"
        >
          {book.title}
          {(book.cover || book.cover_url) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={book.cover || book.cover_url}
              alt=""
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
        </button>
      ))}
    </div>
  );
}
