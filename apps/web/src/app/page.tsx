import { ThemeSwitcher } from '@/components/theme-switcher';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';
const SWAGGER_URL = process.env.NEXT_PUBLIC_SWAGGER_URL ?? 'http://localhost:3001/api/docs';

const MODULES = [
  'Trang chủ',
  'Lộ trình',
  'Bộ từ vựng',
  'Từ vựng',
  'Học từ vựng (Flashcard, Quiz, Listening, Typing, Matching)',
  'Xếp hạng & Gamification',
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-16">
      <div
        className="rounded-2xl border p-8 shadow-sm"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span
              className="inline-block rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase"
              style={{
                backgroundColor: 'var(--surface-muted)',
                color: 'var(--accent)',
              }}
            >
              Phase 1 Foundation Ready
            </span>
            <h1 className="mt-3 text-3xl font-bold tracking-tight">VocabStudy</h1>
          </div>
          <ThemeSwitcher />
        </div>

        <p className="mt-4 text-base leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Frontend (Next.js + TypeScript + Tailwind CSS) đã sẵn sàng chạy độc lập với bộ 4 theme
          (Light, Cream, Navy, Dark) theo PRD v1.1.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div
            className="rounded-xl border p-5"
            style={{
              backgroundColor: 'var(--surface-muted)',
              borderColor: 'var(--border)',
            }}
          >
            <h2 className="text-sm font-semibold uppercase tracking-wide">
              Kết nối Backend &amp; Swagger
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div>
                <dt style={{ color: 'var(--text-muted)' }}>API Base URL</dt>
                <dd className="font-mono text-xs">{API_URL}</dd>
              </div>
              <div>
                <dt style={{ color: 'var(--text-muted)' }}>Swagger Docs</dt>
                <dd>
                  <a
                    href={SWAGGER_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-xs underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    {SWAGGER_URL}
                  </a>
                </dd>
              </div>
            </dl>
          </div>

          <div
            className="rounded-xl border p-5"
            style={{
              backgroundColor: 'var(--surface-muted)',
              borderColor: 'var(--border)',
            }}
          >
            <h2 className="text-sm font-semibold uppercase tracking-wide">
              Phạm vi điều hướng chính
            </h2>
            <ul className="mt-3 space-y-1.5 text-sm" style={{ color: 'var(--text-muted)' }}>
              {MODULES.map((item) => (
                <li key={item}>• {item}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </main>
  );
}
