import React from 'react';
import { cn } from '@/src/lib/utils';

// Warna ikon menandai kelompok menu: oranye = Utama, biru = Pemasaran & Manajemen, hitam = Sistem.
const TONES = {
  orange: 'bg-brand text-ink',
  blue: 'bg-brand-blue text-white',
  ink: 'bg-ink text-white dark:bg-stone-100 dark:text-ink',
};

interface PageHeadingProps {
  icon: React.ElementType;
  title: React.ReactNode;
  description?: React.ReactNode;
  tone?: keyof typeof TONES;
}

/** Judul halaman yang seragam di semua fitur. */
export default function PageHeading({ icon: Icon, title, description, tone = 'orange' }: PageHeadingProps) {
  return (
    <div className="flex items-start sm:items-center gap-4 min-w-0">
      <span className={cn('w-12 h-12 sm:w-14 sm:h-14 shrink-0 rounded-2xl flex items-center justify-center', TONES[tone])}>
        <Icon size={24} />
      </span>
      <div className="min-w-0">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">{title}</h2>
        {description && <p className="mt-1 text-sm text-slate-500 max-w-2xl">{description}</p>}
      </div>
    </div>
  );
}
