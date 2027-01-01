import React from 'react';
import { cn } from '../../lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/* ————————————————— Frame : surface unique sobre ————————————————— */

export const Frame: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <div
    className={cn('ui-frame space-y-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden', className)}
    {...props}
  >
    {children}
  </div>
);

export const FramePanel: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <div
    className={cn('ui-frame-panel overflow-hidden bg-white dark:bg-zinc-900', className)}
    {...props}
  >
    {children}
  </div>
);

/* ————————————————— Table : structure ————————————————— */

interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  wrapperClassName?: string;
}

export const Table: React.FC<TableProps> = ({ className, wrapperClassName, children, ...props }) => (
  <div className={cn('relative w-full overflow-x-auto no-scrollbar', wrapperClassName)}>
    <table className={cn('w-full text-left text-[13px]', className)} {...props}>
      {children}
    </table>
  </div>
);

export const TableHeader: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({ className, children, ...props }) => (
  <thead className={cn('bg-zinc-50 dark:bg-zinc-950/40 [&_tr]:border-b [&_tr]:border-zinc-100 dark:[&_tr]:border-zinc-800 [&_tr]:hover:bg-transparent', className)} {...props}>
    {children}
  </thead>
);

export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({ className, children, ...props }) => (
  <tbody className={cn('divide-y divide-zinc-100 dark:divide-zinc-800', className)} {...props}>
    {children}
  </tbody>
);

export const TableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({ className, children, ...props }) => (
  <tr className={cn('transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40', className)} {...props}>
    {children}
  </tr>
);

export const TableHead: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({ className, children, ...props }) => (
  <th
    className={cn('px-3 py-3 align-middle text-[11.5px] font-semibold whitespace-nowrap text-zinc-500 dark:text-zinc-400', className)}
    {...props}
  >
    {children}
  </th>
);

export const TableCell: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({ className, children, ...props }) => (
  <td className={cn('px-3 py-3 align-middle', className)} {...props}>
    {children}
  </td>
);

/* ————————————————— Badge : libellés sobres sans bordure épaisse ————————————————— */

export type BadgeVariant =
  | 'default'
  | 'secondary'
  | 'outline'
  | 'success'
  | 'info'
  | 'warning'
  | 'destructive'
  | 'purple'
  | 'teal';

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  default: 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950',
  secondary: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300',
  outline: 'border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300',
  success: 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300',
  info: 'bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300',
  warning: 'bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300',
  destructive: 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300',
  purple: 'bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300',
  teal: 'bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300',
};

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: 'sm' | 'default';
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'secondary', size = 'default', className, children, ...props }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 rounded-md font-semibold whitespace-nowrap',
      size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2 py-0.5 text-[11.5px]',
      BADGE_VARIANTS[variant],
      className,
    )}
    {...props}
  >
    {children}
  </span>
);

/* ————————————————— Avatar : initiales sobres ————————————————— */

interface AvatarProps extends React.HTMLAttributes<HTMLSpanElement> {
  size?: 'sm' | 'default' | 'lg';
}

export const Avatar: React.FC<AvatarProps> = ({ size = 'default', className, children, ...props }) => (
  <span
    className={cn(
      'relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-900 dark:bg-zinc-100 font-semibold text-white dark:text-zinc-950 select-none',
      size === 'sm' ? 'h-8 w-8 text-[11px]' : size === 'lg' ? 'h-10 w-10 text-[13px]' : 'h-9 w-9 text-[12px]',
      className,
    )}
    {...props}
  >
    {children}
  </span>
);

export const AvatarImage: React.FC<React.ImgHTMLAttributes<HTMLImageElement>> = ({ className, alt = '', ...props }) => (
  <img className={cn('absolute inset-0 h-full w-full object-cover', className)} alt={alt} {...props} />
);

export const AvatarFallback: React.FC<React.HTMLAttributes<HTMLSpanElement>> = ({ className, children, ...props }) => (
  <span className={cn('flex h-full w-full items-center justify-center', className)} {...props}>
    {children}
  </span>
);

/* ————————————————— Pagination ————————————————— */

interface TablePaginationProps {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  className?: string;
}

function pageWindow(current: number, total: number): Array<number | '…'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const keep = new Set<number>([1, total, current - 1, current, current + 1]);
  const sorted = [...keep].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: Array<number | '…'> = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) out.push('…');
    out.push(p);
    prev = p;
  }
  return out;
}

export const TablePagination: React.FC<TablePaginationProps> = ({ page, pageCount, onPageChange, className }) => {
  if (pageCount <= 1) return null;
  const segment =
    'inline-flex items-center justify-center gap-1 rounded-lg px-2.5 min-h-[34px] text-[12px] font-semibold font-mono tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:pointer-events-none disabled:opacity-35';
  const idle = 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-950 dark:hover:text-zinc-50';
  return (
    <nav aria-label="Pagination du tableau" className={cn('inline-flex items-center gap-0.5', className)}>
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        aria-label="Page précédente"
        className={cn(segment, idle)}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline font-sans">Préc.</span>
      </button>
      {pageWindow(page, pageCount).map((p, i) =>
        p === '…' ? (
          <span key={`ellipsis-${i}`} className="px-1 text-[12px] text-zinc-400" aria-hidden="true">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            aria-current={p === page ? 'page' : undefined}
            aria-label={`Page ${p}`}
            onClick={() => onPageChange(p)}
            className={cn(
              segment,
              'min-w-[34px]',
              p === page
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : idle,
            )}
          >
            {p}
          </button>
        ),
      )}
      <button
        type="button"
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
        aria-label="Page suivante"
        className={cn(segment, idle)}
      >
        <span className="hidden sm:inline font-sans">Suiv.</span>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
};

interface TablePaginationFooterProps {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  rangeStart: number;
  rangeEnd: number;
  total: number;
  label: string;
  className?: string;
}

export const TablePaginationFooter: React.FC<TablePaginationFooterProps> = ({
  page,
  pageCount,
  onPageChange,
  rangeStart,
  rangeEnd,
  total,
  label,
  className,
}) => (
  <div className={cn('flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-zinc-100 dark:border-zinc-800', className)}>
    <p aria-live="polite" className="text-[12px] tabular-nums text-zinc-500 dark:text-zinc-400">
      {total === 0
        ? 'Aucun résultat'
        : `${rangeStart}–${rangeEnd} sur ${total} ${label}`}
    </p>
    <TablePagination page={page} pageCount={pageCount} onPageChange={onPageChange} />
  </div>
);
