'use client';

import React, { useMemo } from 'react';
import { GeoBook } from '@/lib/geo-types';
import { useGeoStore } from '@/lib/geo-store';
import CountryView, { ViewMode } from '@/components/country-view';

interface WaveViewProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  openId?: number | null;
  onSelectBook?: (book: GeoBook) => void;
  onBackToGlobe?: () => void;
}

export default function WaveView({
  viewMode,
  onViewModeChange,
  openId,
  onSelectBook,
  onBackToGlobe,
}: WaveViewProps) {
  const countries = useGeoStore((state) => state.countries);
  const books = useMemo(() => countries.flatMap((country) => country.books), [countries]);
  const shelf = useMemo(
    () => ({
      name: 'Global Library',
      flag: '🌐',
      tagline: 'Every canonical work from across the world.',
      books,
    }),
    [books],
  );

  return (
    <CountryView
      country={shelf}
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
      openId={openId}
      onSelectBook={onSelectBook}
      onBackToGlobe={onBackToGlobe}
      backLabel="Browse by country"
    />
  );
}
