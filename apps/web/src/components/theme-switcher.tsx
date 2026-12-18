'use client';

import { useEffect, useState } from 'react';

type ThemeKey = 'light' | 'cream' | 'navy' | 'dark';

const THEMES: { key: ThemeKey; label: string }[] = [
  { key: 'light', label: 'Light' },
  { key: 'cream', label: 'Cream' },
  { key: 'navy', label: 'Navy' },
  { key: 'dark', label: 'Dark' },
];

const STORAGE_KEY = 'vocabstudy.theme';

export function ThemeSwitcher() {
  const [theme, setTheme] = useState<ThemeKey>('light');

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY) as ThemeKey | null;
    if (saved && THEMES.some((item) => item.key === saved)) {
      setTheme(saved);
      document.documentElement.setAttribute('data-theme', saved);
    }
  }, []);

  const handleSelect = (nextTheme: ThemeKey) => {
    setTheme(nextTheme);
    document.documentElement.setAttribute('data-theme', nextTheme);
    window.localStorage.setItem(STORAGE_KEY, nextTheme);
  };

  return (
    <div
      className="inline-flex items-center gap-1 rounded-xl border p-1"
      style={{
        backgroundColor: 'var(--surface-muted)',
        borderColor: 'var(--border)',
      }}
      role="group"
      aria-label="Chọn giao diện"
    >
      {THEMES.map((item) => {
        const isActive = theme === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => handleSelect(item.key)}
            className="cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
            style={
              isActive
                ? {
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-contrast)',
                  }
                : {
                    color: 'var(--text-muted)',
                  }
            }
            aria-pressed={isActive}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
