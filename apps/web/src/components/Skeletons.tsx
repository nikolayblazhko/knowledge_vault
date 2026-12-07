export function TreeSkeleton() {
  return (
    <div className="skeleton-tree" aria-label="Загружаю дерево" aria-busy="true">
      {[76, 58, 84, 64, 72, 48].map((width, index) => (
        <div className="skeleton-tree-row" key={index}>
          <span className="skeleton skeleton-icon" />
          <span className="skeleton" style={{ width: `${width}%` }} />
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-label="Загружаю" aria-busy="true">
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-list-row" key={index}>
          <span className="skeleton skeleton-icon" />
          <span className="skeleton-list-lines">
            <span className="skeleton" style={{ width: `${58 + (index % 3) * 12}%` }} />
            <span className="skeleton skeleton-short" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function NoteSkeleton() {
  return (
    <div className="skeleton-note" aria-label="Загружаю заметку" aria-busy="true">
      <span className="skeleton" style={{ width: '38%', height: 26 }} />
      <span className="skeleton" style={{ width: '72%' }} />
      <span className="skeleton" style={{ width: '92%' }} />
      <span className="skeleton" style={{ width: '86%' }} />
      <span className="skeleton" style={{ width: '64%' }} />
    </div>
  );
}
