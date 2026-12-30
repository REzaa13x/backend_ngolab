import React from 'react';

// Tiap sapuan terdiri dari banyak serat; serat tepi putus-putus seperti kuas yang mulai kering.
const COLORS = ['#FF6D00', '#FF7F1A', '#FF8F33', '#FFA24D'];

function Stroke({ path, fibers, gap }: { path: (offset: number) => string; fibers: number; gap: number }) {
  return (
    <>
      {Array.from({ length: fibers }, (_, i) => {
        const edge = Math.abs(i - (fibers - 1) / 2) / ((fibers - 1) / 2);
        const dry = edge > 0.55;
        return (
          <path
            key={i}
            d={path(i * gap)}
            fill="none"
            stroke={COLORS[(i * 7) % COLORS.length]}
            strokeWidth={dry ? gap * (1.25 - edge * 0.7) : gap * 1.5}
            strokeLinecap="round"
            strokeDasharray={dry ? `${260 + ((i * 83) % 240)} ${18 + ((i * 37) % 50)} ${90 + ((i * 59) % 160)} ${26 + ((i * 29) % 60)}` : undefined}
            strokeDashoffset={(i * 131) % 300}
          />
        );
      })}
    </>
  );
}

/** Sapuan kuas oranye untuk sudut kiri atas; putar 180 derajat untuk sudut kanan bawah. */
export default function BrushBackdrop({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 800 480" aria-hidden="true" className={className}>
      <Stroke fibers={17} gap={11} path={o => `M-60 ${430 - o}C160 ${350 - o} 340 ${200 - o} 520 ${-30 - o}`} />
    </svg>
  );
}
