import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { INTRO_SEEN_KEY } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';

export type IntroPhase = 'hold' | 'open' | 'done';

// Harus sama dengan jeda animasi .intro-* di index.css.
const OPEN_AT = 1750;
const DONE_AT = 2600;

/** Tahap layar pembuka: tampil setelah berhasil login, dan sekali saat tab baru dibuka. */
export function useIntro(): IntroPhase {
  const [phase, setPhase] = useState<IntroPhase>(() => {
    const skip = window.matchMedia('(prefers-reduced-motion: reduce)').matches || sessionStorage.getItem(INTRO_SEEN_KEY) === '1';
    return skip ? 'done' : 'hold';
  });

  // Dijadwalkan sekali saja, saat aplikasi terbuka.
  useEffect(() => {
    sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    if (phase === 'done') return;
    const open = window.setTimeout(() => setPhase('open'), OPEN_AT);
    const done = window.setTimeout(() => setPhase('done'), DONE_AT);
    return () => {
      window.clearTimeout(open);
      window.clearTimeout(done);
    };
  }, []);

  return phase;
}

/** Logo menyala di tengah, terbang ke tempatnya di sidebar, lalu halaman terbuka melingkar dari sana. */
export default function IntroSplash({ phase, name }: { phase: IntroPhase; name?: string }) {
  const { settings } = useSettings();
  const screenRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const screen = screenRef.current;
    const logo = logoRef.current;
    if (!screen || !logo) return;
    // Di HP sidebar tersembunyi, jadi logo menuju tombol menu.
    const target = [document.querySelector('#main-navigation img'), document.querySelector('[aria-label="Buka navigasi"]')]
      .map(element => element?.getBoundingClientRect())
      .find(box => box && box.width > 0);
    if (!target) return;
    const start = { x: logo.offsetLeft + logo.offsetWidth / 2, y: logo.offsetTop + logo.offsetHeight / 2 };
    const end = { x: target.left + target.width / 2, y: target.top + target.height / 2 };
    screen.style.setProperty('--fly-x', `${end.x - start.x}px`);
    screen.style.setProperty('--fly-y', `${end.y - start.y}px`);
    screen.style.setProperty('--fly-scale', String(target.width / logo.offsetWidth));
    screen.style.setProperty('--hole-x', `${end.x}px`);
    screen.style.setProperty('--hole-y', `${end.y}px`);
  }, []);

  if (phase === 'done') return null;
  return (
    // Selama halaman masih tertutup, klik ditahan agar tidak mengenai tombol yang belum terlihat.
    <div ref={screenRef} className="intro-splash" style={{ pointerEvents: phase === 'hold' ? 'auto' : 'none' }}>
      <div ref={logoRef} className="intro-fly">
        <img src={settings.brand_logo_url || '/ngolab-logo-on-orange.png'} alt="" className="intro-splash-logo" />
      </div>
      <p role="status" className="intro-text">Selamat datang{name ? `, ${name}` : ''}</p>
    </div>
  );
}
