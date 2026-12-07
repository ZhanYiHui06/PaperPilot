import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cn } from './cn';

export interface Column<T> {
  key: string;
  title: React.ReactNode;
  /** CSS width, e.g. 120 or '30%'. Columns without one share the rest. */
  width?: number | string;
  align?: 'left' | 'right' | 'center';
  /** Comparator for ascending order; makes the header clickable. */
  sort?: (a: T, b: T) => number;
  render: (row: T) => React.ReactNode;
  className?: string;
}

export interface TableProps<T> {
  columns: ReadonlyArray<Column<T>>;
  rows: ReadonlyArray<T>;
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  /** Highlight a row, e.g. the one open in a detail view. */
  activeKey?: string | null;
  className?: string;
}

/** Plain data table: sticky header, hairline rows, click to open. */
export function Table<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  defaultSort,
  activeKey,
  className,
}: TableProps<T>): React.ReactElement {
  const [sort, setSort] = useState(defaultSort ?? null);

  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key);
    if (!col?.sort || !sort) return rows;
    const cmp = col.sort;
    const list = [...rows].sort(cmp);
    return sort.dir === 'desc' ? list.reverse() : list;
  }, [rows, columns, sort]);

  const toggle = (key: string): void =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));

  return (
    <table className={cn('w-full table-fixed border-separate border-spacing-0 text-body', className)}>
      <colgroup>
        {columns.map((c) => (
          <col key={c.key} style={{ width: c.width }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {columns.map((c) => {
            const active = sort?.key === c.key;
            const Icon = !active ? ChevronsUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
            return (
              <th
                key={c.key}
                scope="col"
                aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                className={cn(
                  'sticky top-0 z-[1] h-9 border-b border-line bg-elevated px-3 text-left text-caption font-medium whitespace-nowrap text-fg-muted',
                  c.align === 'right' && 'text-right',
                  c.align === 'center' && 'text-center',
                )}
              >
                {c.sort ? (
                  <button
                    type="button"
                    onClick={() => toggle(c.key)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-medium text-inherit hover:text-fg-strong',
                      active && 'text-fg-strong',
                    )}
                  >
                    {c.title}
                    <Icon className={cn('size-3', !active && 'opacity-50')} />
                  </button>
                ) : (
                  c.title
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => {
          const key = rowKey(row);
          return (
            <tr
              key={key}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              data-active={activeKey === key || undefined}
              className={cn(
                'group transition-colors duration-100',
                onRowClick && 'cursor-pointer hover:bg-elevated',
                'data-[active]:bg-tint',
              )}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={cn(
                    'h-10 truncate border-b border-hairline px-3 text-fg group-last:border-b-0',
                    c.align === 'right' && 'text-right',
                    c.align === 'center' && 'text-center',
                    c.className,
                  )}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
