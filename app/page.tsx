'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useBookStore } from '@/lib/book-store';
import { useGeoStore } from '@/lib/geo-store';
import { Book } from '@/lib/types';
import { Waves } from 'lucide-react';
import EarthGlobe from '@/components/earth-globe';
import CountryView, { ViewMode } from '@/components/country-view';
import WaveView from '@/components/wave-view';
import BookDetailsModal from '@/components/book-details-modal';
import LoadingScreen from '@/components/loading-screen';
import { GeoBook } from '@/lib/geo-types';

export default function Home() {
  const {
    books,
    setBooks,
    selectedBook,
    setSelectedBook,
  } = useBookStore();

  const {
    countries,
    activeCountry,
    hoveredCountry,
    appMode,
    enterCountry,
    enterWave,
    exitToGlobe,
    setHoveredCountry,
    selectRandomCountry,
  } = useGeoStore();

  const [activeModal, setActiveModal] = useState<'details' | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('field');
  const [isIntroReady, setIsIntroReady] = useState(false);
  const [introDismissed, setIntroDismissed] = useState(false);


  // Trigger intro readiness once topology and initial assets settle
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsIntroReady(true);
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  // Sync books from /data/books.json in background if needed
  useEffect(() => {
    async function syncBooks() {
      try {
        const res = await fetch('/data/books.json');
        if (res.ok) {
          const data: Book[] = await res.json();
          if (data && data.length > books.length) {
            setBooks(data);
          }
        }
      } catch {
        // use default preloaded books
      }
    }
    syncBooks();
  }, [books.length, setBooks]);

  const handleCloseDock = useCallback(() => {
    setActiveModal(null);
    setSelectedBook(null);
  }, [setSelectedBook]);

  // Global Keyboard Navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const typing =
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA';
      if (typing && e.key !== 'Escape') return;

      if (e.code === 'Space') {
        if (appMode === 'globe') {
          e.preventDefault();
          selectRandomCountry();
        } else if (appMode === 'country') {
          e.preventDefault();
          if (activeCountry && activeCountry.books.length > 0) {
            const chosen =
              activeCountry.books[Math.floor(Math.random() * activeCountry.books.length)];
            setSelectedBook(chosen);
            setActiveModal('details');
          }
        } else if (appMode === 'wave') {
          e.preventDefault();
          const pool = countries.flatMap((country) => country.books);
          if (pool.length > 0) {
            const chosen = pool[Math.floor(Math.random() * pool.length)];
            setSelectedBook(chosen);
            setActiveModal('details');
          }
        }
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        if (activeModal) {
          e.preventDefault();
          handleCloseDock();
        } else if (appMode === 'country' || appMode === 'wave') {
          e.preventDefault();
          handleCloseDock();
          exitToGlobe();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeModal,
    appMode,
    activeCountry,
    countries,
    handleCloseDock,
    selectRandomCountry,
    setSelectedBook,
    exitToGlobe,
  ]);

  const handleSelectBook = useCallback(
    (book: Book) => {
      setSelectedBook(book);
      setActiveModal('details');
    },
    [setSelectedBook]
  );

  const handleBackToGlobe = useCallback(() => {
    handleCloseDock();
    exitToGlobe();
  }, [exitToGlobe, handleCloseDock]);

  const handleNextBook = useCallback(() => {
    if (!selectedBook) return;
    const pool =
      appMode === 'country' && activeCountry
        ? activeCountry.books
        : countries.flatMap((c) => c.books);
    if (pool.length === 0) return;
    const idx = pool.findIndex((b) => b.id === selectedBook.id);
    const next = pool[(idx + 1) % pool.length];
    setSelectedBook(next);
  }, [selectedBook, appMode, activeCountry, countries, setSelectedBook]);

  const handlePrevBook = useCallback(() => {
    if (!selectedBook) return;
    const pool =
      appMode === 'country' && activeCountry
        ? activeCountry.books
        : countries.flatMap((c) => c.books);
    if (pool.length === 0) return;
    const idx = pool.findIndex((b) => b.id === selectedBook.id);
    const prev = pool[(idx - 1 + pool.length) % pool.length];
    setSelectedBook(prev);
  }, [selectedBook, appMode, activeCountry, countries, setSelectedBook]);

  const isDetailsDockOpen = activeModal === 'details' && !!selectedBook;
  const openId = isDetailsDockOpen ? selectedBook.id : null;
  const countryOpen = appMode === 'country' && !!activeCountry;
  const waveOpen = appMode === 'wave';
  const overlayOpen = countryOpen || waveOpen;
  const detailCountry =
    appMode === 'country'
      ? activeCountry?.name
      : selectedBook && 'country' in selectedBook
        ? (selectedBook as GeoBook).country
        : undefined;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-black text-zinc-100 select-none">
      <EarthGlobe
        countries={countries}
        onSelectCountry={enterCountry}
        hoveredCountry={hoveredCountry}
        onHoverCountry={setHoveredCountry}
        interactive={!overlayOpen}
      />

      {introDismissed && appMode === 'globe' && (
        <button
          type="button"
          onClick={enterWave}
          className="group fixed left-4 top-4 z-40 inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-2.5 text-sm font-semibold text-black shadow-[0_12px_28px_-10px_rgba(0,0,0,0.8)] backdrop-blur-md transition-all hover:bg-white hover:scale-105 hover:shadow-[0_16px_32px_-8px_rgba(255,255,255,0.25)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-95 sm:left-6 sm:top-5"
        >
          <Waves className="h-4 w-4 transition-transform group-hover:scale-110" aria-hidden="true" />
          <span>All books</span>
          <span className="rounded-full bg-zinc-200/90 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-700">
            Shelf
          </span>
        </button>
      )}

      {countryOpen && activeCountry && (
        <CountryView
          key={activeCountry.id}
          country={activeCountry}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          openId={openId}
          onBackToGlobe={handleBackToGlobe}
          onSelectBook={handleSelectBook}
        />
      )}

      {waveOpen && (
        <WaveView
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          openId={openId}
          onSelectBook={handleSelectBook}
          onBackToGlobe={handleBackToGlobe}
        />
      )}

      <BookDetailsModal
        isOpen={isDetailsDockOpen}
        book={selectedBook}
        countryName={detailCountry}
        onClose={handleCloseDock}
        onNextBook={handleNextBook}
        onPrevBook={handlePrevBook}
        showCover={viewMode !== 'field'}
      />

      {/* Atmospheric Intro Loading Screen: "theres nothing to read" with animated dots */}
      {!introDismissed && (
        <LoadingScreen
          isReady={isIntroReady}
          onFinished={() => setIntroDismissed(true)}
        />
      )}
    </main>
  );
}
