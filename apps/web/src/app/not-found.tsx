import Link from 'next/link';

export default function NotFound() {
  return (
    <div style={{ display: 'grid', gap: 12, padding: 24 }}>
      <h1 style={{ margin: 0, fontSize: '1.25rem' }}>Page not found</h1>
      <Link href="/" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
        Go to the home page
      </Link>
    </div>
  );
}
