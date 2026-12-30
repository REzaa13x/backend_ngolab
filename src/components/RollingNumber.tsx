import React, { useEffect, useState } from 'react';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function RollingDigit({ digit, delay }: { digit: number; delay: number; key?: React.Key }) {
  // Tiap digit mulai dari 0 saat pertama muncul, termasuk digit baru ketika angkanya bertambah panjang.
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(digit), 40);
    return () => window.clearTimeout(timer);
  }, [digit]);

  return (
    <span className="rolling-digit">
      <span
        className="rolling-digit-strip"
        style={{ transform: `translateY(-${current * 10}%)`, transitionDelay: `${delay}ms` }}
      >
        {DIGITS.map(d => <span key={d}>{d}</span>)}
      </span>
    </span>
  );
}

/** Menampilkan teks angka yang sudah diformat (mis. "Rp 1.250.000") dengan digit bergulir. */
export default function RollingNumber({ value }: { value: string }) {
  const chars = Array.from(value);
  return (
    <span className="inline-flex">
      <span className="sr-only">{value}</span>
      <span aria-hidden="true" className="rolling-number">
        {chars.map((char, index) => {
          // Kunci dihitung dari kanan agar digit satuan tetap elemen yang sama saat angka memanjang.
          const place = chars.length - index;
          return /\d/.test(char)
            ? <RollingDigit key={`digit-${place}`} digit={Number(char)} delay={index * 45} />
            : <span key={`text-${place}`} className="whitespace-pre">{char}</span>;
        })}
      </span>
    </span>
  );
}
