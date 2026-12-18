import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'VocabStudy — Nền tảng học từ vựng tiếng Anh',
  description:
    'Học, quản lý, ghi nhớ và ôn tập từ vựng tiếng Anh với Flashcard, Quiz, Listening, Typing, Matching và SRS.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" data-theme="light" suppressHydrationWarning>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
