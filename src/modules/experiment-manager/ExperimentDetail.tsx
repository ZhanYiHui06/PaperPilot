import { memo, useEffect, useRef, useState } from 'react';
import { Clock, Database, Sparkles, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import type { Experiment } from '@shared/types';
import { Button, Dialog, Markdown, Spinner, confirm, toast } from '@renderer/ui';
import { ExperimentTypeBadge } from './experimentTypes';
import { parseResultsTable } from './resultsUtils';
import { useExperimentStore } from './store';

interface ExperimentDetailProps {
  experiment: Experiment | null;
  open: boolean;
  onClose: () => void;
}

function SectionTitle({ children, extra }: { children: React.ReactNode; extra?: React.ReactNode }): React.ReactElement {
  return (
    <div className="mb-2 flex items-center gap-2">
      <h3 className="m-0 text-body font-semibold text-fg-strong">{children}</h3>
      {extra && <div className="ml-auto">{extra}</div>}
    </div>
  );
}

function Results({ experiment }: { experiment: Experiment }): React.ReactElement {
  const table = parseResultsTable(experiment.metrics);
  if (table && table.methods.length > 0) {
    return (
      <div className="overflow-x-auto rounded-md ring-1 ring-line">
        <table className="w-full border-separate border-spacing-0 text-body">
          <thead>
            <tr>
              <th className="border-b border-line bg-elevated px-3 py-2 text-left text-caption font-medium whitespace-nowrap text-fg-muted">
                方法
              </th>
              {table.metric_names.map((name, i) => (
                <th
                  key={i}
                  className="border-b border-line bg-elevated px-3 py-2 text-right text-caption font-medium whitespace-nowrap text-fg-muted"
                >
                  {name || `指标 ${i + 1}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.methods.map((m, ri) => (
              <tr key={ri} className="group">
                <td className="border-b border-hairline px-3 py-2 font-medium whitespace-nowrap text-fg-strong group-last:border-b-0">
                  {m.name || `方法 ${ri + 1}`}
                </td>
                {table.metric_names.map((_, ci) => (
                  <td
                    key={ci}
                    className="pp-num border-b border-hairline px-3 py-2 text-right font-mono text-fg group-last:border-b-0"
                  >
                    {m.values[ci] || <span className="text-fg-subtle">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const entries = experiment.metrics ? Object.entries(experiment.metrics) : [];
  if (entries.length > 0) {
    return (
      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-md bg-elevated p-3 ring-1 ring-hairline">
        {entries.map(([k, v]) => (
          <div key={k} className="flex items-center gap-2 text-body">
            <dt className="text-fg-muted">{k}</dt>
            <dd className="pp-num m-0 ml-auto font-mono text-fg-strong">{String(v)}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return <p className="m-0 text-body text-fg-subtle">还没有填写实验结果。</p>;
}

function ExperimentDetailComp({ experiment, open, onClose }: ExperimentDetailProps): React.ReactElement | null {
  const [summarizing, setSummarizing] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const deleteExperiment = useExperimentStore((s) => s.deleteExperiment);

  // Keep the last experiment so the dialog can animate out with its content.
  const lastRef = useRef<Experiment | null>(null);
  if (experiment) lastRef.current = experiment;
  const exp = experiment ?? lastRef.current;

  useEffect(() => {
    if (experiment) setSummary(null);
  }, [experiment]);

  if (!exp) return null;

  const handleSummarize = async (): Promise<void> => {
    setSummarizing(true);
    try {
      const content = JSON.stringify({
        name: exp.name,
        type: exp.experiment_type,
        dataset: exp.dataset,
        metrics: exp.metrics,
        notes: exp.notes,
      });
      setSummary(await window.api.llm.summarize('experiment', content));
    } catch (e) {
      toast.error({ title: '生成摘要失败', description: (e as Error).message });
    } finally {
      setSummarizing(false);
    }
  };

  const handleDelete = (): void => {
    void confirm({
      title: '删除实验',
      description: `确定要删除「${exp.name}」吗？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteExperiment(exp.id);
          toast.success({ title: '实验已删除' });
          onClose();
        } catch (e) {
          toast.error({ title: '删除失败', description: e instanceof Error ? e.message : String(e) });
        }
      },
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{exp.name}</span>
          <ExperimentTypeBadge type={exp.experiment_type} />
        </span>
      }
      description={
        <span className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <Database className="size-3.5" />
            {exp.dataset || '未指定数据集'}
          </span>
          <span className="pp-num flex items-center gap-1.5">
            <Clock className="size-3.5" />
            {format(new Date(exp.created_at), 'yyyy-MM-dd HH:mm')}
          </span>
        </span>
      }
      footer={
        <>
          <Button variant="ghost-danger" icon={<Trash2 />} onClick={handleDelete} className="mr-auto">
            删除实验
          </Button>
          <Button onClick={onClose}>关闭</Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <section>
          <SectionTitle>实验结果</SectionTitle>
          <Results experiment={exp} />
        </section>

        <section>
          <SectionTitle>备注</SectionTitle>
          {exp.notes ? (
            <p className="m-0 text-body leading-relaxed break-words whitespace-pre-wrap text-fg">{exp.notes}</p>
          ) : (
            <p className="m-0 text-body text-fg-subtle">没有备注。</p>
          )}
        </section>

        <section>
          <SectionTitle
            extra={
              <Button size="sm" icon={<Sparkles />} loading={summarizing} onClick={() => void handleSummarize()}>
                {summary ? '重新生成' : '生成摘要'}
              </Button>
            }
          >
            AI 摘要
          </SectionTitle>
          {summarizing ? (
            <div className="flex items-center gap-2 py-2 text-body text-fg-muted">
              <Spinner /> 正在整理实验设置与结果…
            </div>
          ) : summary ? (
            <div className="rounded-md bg-elevated p-3 ring-1 ring-hairline">
              <Markdown>{summary}</Markdown>
            </div>
          ) : (
            <p className="m-0 text-body text-fg-subtle">让 AI 整理本次实验的设置与结果，只做归纳，不给优化建议。</p>
          )}
        </section>
      </div>
    </Dialog>
  );
}

export const ExperimentDetail = memo(ExperimentDetailComp);
