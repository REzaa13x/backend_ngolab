import React from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';

type TransitionDocument = Document & { startViewTransition?: (update: () => void) => unknown };

/** Mengganti mode terang/gelap di perangkat ini; tampilan baru menyebar seperti tinta dari tombol. */
export default function ThemeToggle() {
  const { themeMode, setThemeMode } = useSettings();
  const isDark = themeMode === 'dark';

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const next = isDark ? 'light' : 'dark';
    const doc = document as TransitionDocument;
    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setThemeMode(next);
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    document.documentElement.style.setProperty('--ink-x', `${box.left + box.width / 2}px`);
    document.documentElement.style.setProperty('--ink-y', `${box.top + box.height / 2}px`);
    doc.startViewTransition(() => {
      flushSync(() => setThemeMode(next));
      // Kelas harus sudah terpasang sebelum browser memotret tampilan baru.
      document.documentElement.classList.toggle('dark', next === 'dark');
    });
  };

  const label = isDark ? 'Pakai mode terang' : 'Pakai mode gelap';
  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      className="p-2 rounded-full text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
    >
      {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
    </button>
  );
}
