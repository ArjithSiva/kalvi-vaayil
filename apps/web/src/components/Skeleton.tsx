export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="kv-skeleton"
          style={{ width: i === rows - 1 ? '68%' : '100%', height: i === 0 ? '1.5rem' : '1rem' }}
        />
      ))}
    </div>
  );
}
