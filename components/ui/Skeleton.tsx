export function Skeleton({ h = 16, w = '100%', r = 8, className = '' }: { h?: number; w?: number | string; r?: number; className?: string }) {
  return <span className={`skeleton ${className}`} style={{ height: h, width: w, borderRadius: r }} aria-hidden />;
}

export function PageSkeleton() {
  return (
    <div className="page" role="status" aria-label="Loading">
      <Skeleton h={14} w={120} />
      <div style={{ height: 14 }} />
      <Skeleton h={44} w="46%" r={10} />
      <div style={{ height: 28 }} />
      <div className="metric-grid">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} h={118} r={16} />
        ))}
      </div>
      <div style={{ height: 20 }} />
      <Skeleton h={280} r={16} />
      <span className="sr-only">Loading your workspace…</span>
    </div>
  );
}
