import { Children, useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface MasonryGridProps {
  children: ReactNode;
  className?: string;
}

function getResponsiveColumnCount(): number {
  if (typeof window === 'undefined') return 4;
  if (window.matchMedia('(min-width: 1024px)').matches) return 4;
  if (window.matchMedia('(min-width: 768px)').matches) return 3;
  return 2;
}

function useMasonryColumnCount(): number {
  const [columnCount, setColumnCount] = useState(getResponsiveColumnCount);

  useEffect(() => {
    const lgQuery = window.matchMedia('(min-width: 1024px)');
    const mdQuery = window.matchMedia('(min-width: 768px)');
    const sync = () => {
      setColumnCount(lgQuery.matches ? 4 : mdQuery.matches ? 3 : 2);
    };
    sync();
    lgQuery.addEventListener('change', sync);
    mdQuery.addEventListener('change', sync);
    return () => {
      lgQuery.removeEventListener('change', sync);
      mdQuery.removeEventListener('change', sync);
    };
  }, []);

  return columnCount;
}

// Row-first staggered visual feed: preserves left-to-right chronological/hot order,
// keeps column heights balanced, and avoids reflow jumps on pagination.
export function MasonryGrid({ children, className }: MasonryGridProps) {
  const columnCount = useMasonryColumnCount();
  const items = Children.toArray(children);
  const columns = Array.from({ length: columnCount }, () => [] as ReactNode[]);

  items.forEach((item, index) => {
    columns[index % columnCount].push(item);
  });

  return (
    <div
      className={cn(
        'grid items-start gap-x-3 sm:gap-x-5 md:gap-x-6 lg:gap-x-7',
        columnCount === 4
          ? 'grid-cols-4'
          : columnCount === 3
            ? 'grid-cols-3'
            : 'grid-cols-2',
        className,
      )}
    >
      {columns.map((columnItems, colIndex) => (
        <div key={colIndex} className="flex min-w-0 flex-col gap-y-5 sm:gap-y-7">
          {columnItems}
        </div>
      ))}
    </div>
  );
}

// Match the loaded visual feed while covers are loading.
export function MasonrySkeleton({ count = 8 }: { count?: number }) {
  return (
    <MasonryGrid>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="min-w-0">
          <div
            className="overflow-hidden rounded-xl"
            style={{ aspectRatio: i % 3 === 0 ? '3/4' : i % 3 === 1 ? '1/1' : '4/5' }}
          >
            <div className="h-full w-full animate-pulse bg-muted/70" />
          </div>
          <div className="mt-2.5 space-y-2 sm:mt-3">
            <div className="h-3.5 w-4/5 animate-pulse rounded bg-muted/70" />
            <div className="flex items-center justify-between">
              <div className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
              <div className="h-3 w-10 animate-pulse rounded bg-muted/50" />
            </div>
          </div>
        </div>
      ))}
    </MasonryGrid>
  );
}
