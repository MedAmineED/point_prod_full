// Placeholders that keep the layout steady while data loads; shimmer stops with reduced motion.

export function Skeleton({ width, height = 14, className }: { width?: number | string; height?: number | string; className?: string }) {
  return <span className={`skeleton${className ? ` ${className}` : ''}`} style={{ width, height }} aria-hidden />;
}

export function SkeletonRows({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div className="skeleton-rows" role="status" aria-label="Chargement">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="skeleton-row">
          {Array.from({ length: columns }, (_, column) => <Skeleton key={column} width={column === 0 ? '38%' : '14%'} />)}
        </div>
      ))}
    </div>
  );
}

export function SkeletonBoard({ tallies = 5 }: { tallies?: number }) {
  return (
    <div className="board skeleton-board" role="status" aria-label="Chargement">
      <div className="board-top"><Skeleton width={220} height={18} /><Skeleton width={160} /></div>
      <div className="tallies">
        {Array.from({ length: tallies }, (_, i) => (
          <div key={i} className="tally"><Skeleton width={80} /><Skeleton width="60%" height={48} className="skeleton-gap" /><Skeleton width={120} height={12} /></div>
        ))}
      </div>
    </div>
  );
}
