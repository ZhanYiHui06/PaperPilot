// A results table (methods × metrics) as a LaTeX booktabs table.

export interface ResultsTableInput {
  metric_names: string[];
  methods: { name: string; values: (string | number | null)[] }[];
}

export interface LatexTableOptions {
  caption?: string;
  label?: string;
  /** Per metric: bold the highest ('max') or lowest ('min') value. */
  best?: Record<string, 'max' | 'min'>;
  /** Round numeric cells to this many decimals; omitted = as stored. */
  decimals?: number;
}

const SPECIAL: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '&': '\\&',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  _: '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
};

export function escapeLatex(text: string): string {
  return text.replace(/[\\&%$#_{}~^]/g, (c) => SPECIAL[c]);
}

function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v.trim().replace(/%$/, ''));
  return Number.isFinite(n) ? n : null;
}

export function resultsToLatex(table: ResultsTableInput, options: LatexTableOptions = {}): string {
  const { metric_names: metrics, methods } = table;
  const bestRow = metrics.map((m) => {
    const dir = options.best?.[m];
    if (!dir) return -1;
    let best = -1;
    let bestVal = 0;
    methods.forEach((row, i) => {
      const v = num(row.values[metrics.indexOf(m)]);
      if (v === null) return;
      if (best < 0 || (dir === 'max' ? v > bestVal : v < bestVal)) {
        best = i;
        bestVal = v;
      }
    });
    return best;
  });

  const cell = (raw: unknown, row: number, col: number): string => {
    if (raw === null || raw === undefined || raw === '') return '--';
    const n = num(raw);
    let text = n !== null && options.decimals !== undefined ? n.toFixed(options.decimals) : escapeLatex(String(raw));
    if (bestRow[col] === row) text = `\\textbf{${text}}`;
    return text;
  };

  const lines = [
    '\\begin{table}[t]',
    '  \\centering',
    ...(options.caption ? [`  \\caption{${escapeLatex(options.caption)}}`] : []),
    ...(options.label ? [`  \\label{${options.label.replace(/[^A-Za-z0-9:_.-]/g, '')}}`] : []),
    `  \\begin{tabular}{l${'c'.repeat(metrics.length)}}`,
    '    \\toprule',
    `    Method & ${metrics.map(escapeLatex).join(' & ')} \\\\`,
    '    \\midrule',
    ...methods.map(
      (row, i) => `    ${escapeLatex(row.name)} & ${metrics.map((_, c) => cell(row.values[c], i, c)).join(' & ')} \\\\`,
    ),
    '    \\bottomrule',
    '  \\end{tabular}',
    '\\end{table}',
  ];
  return lines.join('\n');
}
