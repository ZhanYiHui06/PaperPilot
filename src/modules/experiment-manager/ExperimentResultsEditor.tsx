import { memo, useCallback } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { Button } from '@renderer/ui';

/**
 * Structured experiment results: a methods × metrics matrix.
 * Stored in the Experiment.metrics JSON field.
 */
export interface ExperimentResultTable {
  metric_names: string[];
  methods: Array<{
    name: string;
    values: string[];
  }>;
}

export interface ExperimentResultsEditorProps {
  
  value?: ExperimentResultTable | null;
  
  onChange?: (value: ExperimentResultTable | null) => void;
}

function ensureTable(value: ExperimentResultTable | null | undefined): ExperimentResultTable {
  if (!value) return { metric_names: [], methods: [] };
  return {
    metric_names: Array.isArray(value.metric_names) ? value.metric_names : [],
    methods: Array.isArray(value.methods) ? value.methods : [],
  };
}

function ensureValues(values: string[] | undefined, len: number): string[] {
  const arr = Array.isArray(values) ? values : [];
  if (arr.length >= len) return arr.slice(0, len);
  return [...arr, ...Array(len - arr.length).fill('')];
}

const CELL =
  'h-8 w-full min-w-0 border-0 bg-transparent px-2.5 text-body text-fg-strong outline-none placeholder:text-fg-subtle focus:bg-surface focus:shadow-[inset_0_0_0_1.5px_var(--pp-accent)]';

/** Spreadsheet-like methods × metrics grid. Empty grid emits null. */
function ExperimentResultsEditorComp({ value, onChange }: ExperimentResultsEditorProps): React.ReactElement {
  const table = ensureTable(value);
  const colCount = table.metric_names.length;

  const emit = useCallback(
    (next: ExperimentResultTable) => {
      const hasAny =
        next.metric_names.some((m) => m.trim()) ||
        next.methods.some((m) => m.name.trim() || m.values.some((v) => v.trim()));
      onChange?.(hasAny || next.metric_names.length > 0 || next.methods.length > 0 ? next : null);
    },
    [onChange],
  );

  const addMetric = (): void =>
    emit({
      metric_names: [...table.metric_names, ''],
      methods: table.methods.map((m) => ({ ...m, values: [...ensureValues(m.values, colCount), ''] })),
    });
  const renameMetric = (ci: number, name: string): void =>
    emit({ ...table, metric_names: table.metric_names.map((n, i) => (i === ci ? name : n)) });
  const deleteMetric = (ci: number): void =>
    emit({
      metric_names: table.metric_names.filter((_, i) => i !== ci),
      methods: table.methods.map((m) => ({ ...m, values: m.values.filter((_, i) => i !== ci) })),
    });
  const addMethod = (): void =>
    emit({ ...table, methods: [...table.methods, { name: '', values: Array(colCount).fill('') }] });
  const renameMethod = (ri: number, name: string): void =>
    emit({ ...table, methods: table.methods.map((m, i) => (i === ri ? { ...m, name } : m)) });
  const setValue = (ri: number, ci: number, v: string): void =>
    emit({
      ...table,
      methods: table.methods.map((m, i) =>
        i === ri ? { ...m, values: ensureValues(m.values, colCount).map((x, j) => (j === ci ? v : x)) } : m,
      ),
    });
  const deleteMethod = (ri: number): void =>
    emit({ ...table, methods: table.methods.filter((_, i) => i !== ri) });

  if (colCount === 0 && table.methods.length === 0) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-dashed border-line-strong px-3 py-2.5">
        <span className="text-body text-fg-subtle">先添加评估指标（列），再添加方法（行）。</span>
        <Button size="sm" icon={<Plus />} onClick={addMetric}>
          添加指标
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-md ring-1 ring-line">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr>
              <th className="w-[140px] border-r border-b border-line bg-elevated px-2.5 text-left text-caption font-medium text-fg-muted">
                方法 \ 指标
              </th>
              {table.metric_names.map((name, ci) => (
                <th key={ci} className="group/h relative min-w-[96px] border-r border-b border-line bg-elevated p-0">
                  <input
                    className={CELL + ' pr-6 font-medium'}
                    value={name}
                    placeholder={`指标 ${ci + 1}`}
                    aria-label={`指标 ${ci + 1} 名称`}
                    onChange={(e) => renameMetric(ci, e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label="删除这一列"
                    onClick={() => deleteMetric(ci)}
                    className="absolute top-1/2 right-1 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent p-0 text-fg-subtle opacity-0 group-hover/h:opacity-100 hover:bg-fill hover:text-danger focus-visible:opacity-100"
                  >
                    <X className="size-3" />
                  </button>
                </th>
              ))}
              <th className="w-9 border-b border-line bg-elevated p-0">
                <button
                  type="button"
                  aria-label="添加指标列"
                  onClick={addMetric}
                  className="flex h-8 w-full cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-fg-subtle hover:bg-tint hover:text-fg-strong"
                >
                  <Plus className="size-3.5" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {table.methods.map((m, ri) => (
              <tr key={ri} className="group/r">
                <td className="border-r border-b border-hairline p-0">
                  <input
                    className={CELL + ' font-medium'}
                    value={m.name}
                    placeholder={`方法 ${ri + 1}`}
                    aria-label={`方法 ${ri + 1} 名称`}
                    onChange={(e) => renameMethod(ri, e.target.value)}
                  />
                </td>
                {table.metric_names.map((_, ci) => (
                  <td key={ci} className="border-r border-b border-hairline p-0">
                    <input
                      className={CELL + ' pp-num text-right font-mono'}
                      value={ensureValues(m.values, colCount)[ci] ?? ''}
                      placeholder="—"
                      onChange={(e) => setValue(ri, ci, e.target.value)}
                    />
                  </td>
                ))}
                <td className="border-b border-hairline p-0">
                  <button
                    type="button"
                    aria-label="删除这一行"
                    onClick={() => deleteMethod(ri)}
                    className="flex h-8 w-full cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-fg-subtle opacity-0 group-hover/r:opacity-100 hover:text-danger focus-visible:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            <tr>
              <td colSpan={colCount + 2} className="p-0">
                <button
                  type="button"
                  onClick={addMethod}
                  className="flex h-8 w-full cursor-pointer items-center gap-1.5 border-0 bg-transparent px-2.5 text-body text-fg-muted hover:bg-elevated hover:text-fg-strong"
                >
                  <Plus className="size-3.5" />
                  添加方法
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const ExperimentResultsEditor = memo(ExperimentResultsEditorComp);
