import React from 'react';

/** Lingkaran silang oranye dari logo Ngolab, dipakai sebagai elemen grafis. */
export default function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={className}>
      <circle cx="50" cy="50" r="45.2" fill="none" stroke="currentColor" strokeWidth="9.4" />
      <g transform="rotate(45 50 50)" fill="currentColor">
        <rect x="20.5" y="40" width="59" height="20" />
        <rect x="40" y="20.5" width="20" height="59" />
      </g>
    </svg>
  );
}
