'use client';

import React, { useMemo } from 'react';
import { GeoBook } from '@/lib/geo-types';
import { useGeoStore } from '@/lib/geo-store';
import CountryView from '@/components/country-view';

interface WaveViewProps {
  openId?: number | null;
  onSelectBook?: (book: GeoBook) => void;
  onBackToGlobe: () => void;
}

export default function WaveView({
  openId,
  onSelectBook,
  onBackToGlobe,
}: WaveViewProps) {
  const countries = useGeoStore((state) => state.countries);
  const books = useMemo(() => countries.flatMap((country) => country.books), [countries]);
  const shelf = useMemo(
    () => ({
      name: 'Global Library',
      books,
    }),
    [books],
  );

  return (
    <CountryView
      country={shelf}
      openId={openId}
      onSelectBook={onSelectBook}
      onBackToGlobe={onBackToGlobe}
      backLabel="Browse by country"
    />
  );
}
