import { useState, useCallback, memo, useEffect } from 'react';
import { AlertCircle, CheckCircle2, FileText, Loader2, X } from 'lucide-react';
import type { Experiment, ExperimentType, ParsedExperimentData } from '@shared/types';
import { FileDropZone } from '@renderer/components/shared/FileDropZone';
import { Button, Dialog, Field, Input, Select, Textarea, cn, toast } from '@renderer/ui';
import { useExperimentStore } from './store';
import { EXPERIMENT_TYPES, EXPERIMENT_TYPE_META } from './experimentTypes';
import { ExperimentResultsEditor } from './ExperimentResultsEditor';
import type { ExperimentResultTable } from './ExperimentResultsEditor';

interface AddExperimentModalProps {
  projectId: string;
  open: boolean;
  onClose: () => void;
}

interface Values {
  name: string;
  experiment_type: ExperimentType;
  dataset: string;
  results: ExperimentResultTable | null;
  notes: string;
}

const EMPTY: Values = { name: '', experiment_type: 'comparison', dataset: '', results: null, notes: '' };

type FileStatus = 'parsing' | 'done' | 'error';

interface UploadedLogFile {
  name: string;
  content: string;
  status: FileStatus;
  parsed?: ParsedExperimentData;
}

const TYPE_OPTIONS = EXPERIMENT_TYPES.map((t) => ({ value: t, label: EXPERIMENT_TYPE_META[t].label }));

/**
 * Merge multiple parsed experiment results into a single unified table.
 * - dataset: first non-null (or join if multiple distinct values)
 * - metric_names: union, preserving first-seen order
 * - methods: combine all methods, aligning values by the merged metric_names
 */
function mergeParsedData(results: ParsedExperimentData[]): {
  dataset: string | null;
  metric_names: string[];
  methods: Array<{ name: string; values: string[] }>;
} {
  // Dataset
  const datasets = results.map((r) => r.dataset).filter((d): d is string => !!d);
  const uniqueDatasets = [...new Set(datasets)];
  const dataset = uniqueDatasets.length === 0 ? null : uniqueDatasets.join(', ');

  // Metric names: union preserving first-seen order
  const metric_names: string[] = [];
  for (const r of results) {
    for (const m of r.metric_names) {
      if (!metric_names.includes(m)) metric_names.push(m);
    }
  }

  // Methods: combine all, align values by merged metric_names
  const methods: Array<{ name: string; values: string[] }> = [];
  for (const r of results) {
    for (const method of r.methods) {
      const values = metric_names.map((metric) => {
        const idx = r.metric_names.indexOf(metric);
        return idx >= 0 ? (method.values[idx] ?? '') : '';
      });
      methods.push({ name: method.name, values });
    }
  }

  return { dataset, metric_names, methods };
}

function AddExperimentModal({ projectId, open, onClose }: AddExperimentModalProps): React.ReactElement {
  const [values, setValues] = useState<Values>(EMPTY);
  const [touched, setTouched] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [logFiles, setLogFiles] = useState<UploadedLogFile[]>([]);
  const addExperiment = useExperimentStore((s) => s.addExperiment);

  useEffect(() => {
    if (open) {
      setValues(EMPTY);
      setTouched(false);
      setLogFiles([]);
    }
  }, [open]);

  const set = <K extends keyof Values>(key: K, v: Values[K]): void => setValues((s) => ({ ...s, [key]: v }));

  const applyMergedResults = useCallback((files: UploadedLogFile[]) => {
    const parsed = files.filter((f) => f.status === 'done' && f.parsed).map((f) => f.parsed!);
    if (parsed.length === 0) return;
    const merged = mergeParsedData(parsed);
    if (merged.metric_names.length === 0 && merged.methods.length === 0) return;
    setValues((s) => ({
      ...s,
      dataset: merged.dataset ?? s.dataset,
      results: { metric_names: merged.metric_names, methods: merged.methods },
    }));
  }, []);

  const handleFilesUpload = useCallback(
    async (files: Array<{ name: string; content: string }>) => {
      const added: UploadedLogFile[] = files.map((f) => ({ ...f, status: 'parsing' }));
      setLogFiles((prev) => [...prev, ...added]);

      const settle = (file: UploadedLogFile, patch: Partial<UploadedLogFile>): void =>
        setLogFiles((prev) => {
          const next = [...prev];
          const i = next.findIndex((f) => f.name === file.name && f.content === file.content && f.status === 'parsing');
          if (i >= 0) next[i] = { ...next[i], ...patch };
          if (patch.status === 'done') applyMergedResults(next);
          return next;
        });

      await Promise.all(
        added.map(async (file) => {
          try {
            const parsed = await window.api.llm.parseExperiment(file.content);
            settle(file, { status: 'done', parsed });
            if (parsed.metric_names.length === 0 && parsed.methods.length === 0) {
              toast.warning({ title: `${file.name} 没有解析出数据`, description: '未找到可识别的实验结果' });
            }
          } catch (e) {
            settle(file, { status: 'error' });
            toast.error({ title: `${file.name} 解析失败`, description: e instanceof Error ? e.message : String(e) });
          }
        }),
      );
      if (files.length > 1)
        toast.success({ title: `已解析 ${files.length} 个日志`, description: '结果已合并到表格中' });
    },
    [applyMergedResults],
  );

  const removeFile = useCallback(
    (index: number) => {
      setLogFiles((prev) => {
        const next = prev.filter((_, i) => i !== index);
        applyMergedResults(next);
        return next;
      });
    },
    [applyMergedResults],
  );

  const nameError = touched && !values.name.trim() ? '请输入实验名称' : undefined;

  const submit = async (): Promise<void> => {
    setTouched(true);
    if (!values.name.trim()) return;
    setIsCreating(true);
    try {
      const input: Partial<Experiment> = {
        project_id: projectId,
        name: values.name.trim(),
        experiment_type: values.experiment_type,
        dataset: values.dataset.trim() || null,
        model: null,
        hyperparameters: null,
        metrics: values.results as unknown as Record<string, unknown> | null,
        notes: values.notes.trim() || null,
      };
      await addExperiment(input);
      toast.success({ title: '实验已创建' });
      onClose();
    } catch (e) {
      toast.error({ title: '创建实验失败', description: e instanceof Error ? e.message : String(e) });
    } finally {
      setIsCreating(false);
    }
  };

  const parsing = logFiles.some((f) => f.status === 'parsing');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="新建实验"
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={isCreating} disabled={parsing} onClick={() => void submit()}>
            创建实验
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-4">
          <Field label="实验名称" required error={nameError}>
            {(id) => (
              <Input
                id={id}
                autoFocus
                maxLength={200}
                placeholder="如 MetaWorld 基准测试"
                value={values.name}
                invalid={!!nameError}
                onChange={(e) => set('name', e.target.value)}
              />
            )}
          </Field>
          <Field label="类型">
            {(id) => (
              <Select
                id={id}
                value={values.experiment_type}
                onChange={(v) => set('experiment_type', v)}
                options={TYPE_OPTIONS}
              />
            )}
          </Field>
          <Field label="数据集" className="col-span-2">
            {(id) => (
              <Input
                id={id}
                placeholder="如 ImageNet、COCO、GLUE"
                value={values.dataset}
                onChange={(e) => set('dataset', e.target.value)}
              />
            )}
          </Field>
        </div>

        <Field label="实验结果" hint="每行一个方法，每列一个指标。也可以上传日志自动填表。">
          {() => <ExperimentResultsEditor value={values.results} onChange={(v) => set('results', v)} />}
        </Field>

        <MultiFileUploadSection
          logFiles={logFiles}
          parsing={parsing}
          onFilesContent={(f) => void handleFilesUpload(f)}
          onRemove={removeFile}
        />

        <Field label="备注">
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              placeholder="实验观察、特殊设置或其他说明"
              value={values.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

interface MultiFileUploadSectionProps {
  logFiles: UploadedLogFile[];
  parsing: boolean;
  onFilesContent: (files: Array<{ name: string; content: string }>) => void;
  onRemove: (index: number) => void;
}

const STATUS: Record<FileStatus, { icon: React.ReactElement; label: string; className: string }> = {
  parsing: { icon: <Loader2 className="size-3.5 animate-spin" />, label: '解析中', className: 'text-fg-muted' },
  done: { icon: <CheckCircle2 className="size-3.5" />, label: '已解析', className: 'text-success' },
  error: { icon: <AlertCircle className="size-3.5" />, label: '失败', className: 'text-danger' },
};

const MultiFileUploadSection = memo(function MultiFileUploadSection({
  logFiles,
  parsing,
  onFilesContent,
  onRemove,
}: MultiFileUploadSectionProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      {logFiles.map((file, index) => {
        const st = STATUS[file.status];
        return (
          <div
            key={index}
            className="flex h-9 items-center gap-2 rounded-sm bg-elevated pr-1 pl-3 ring-1 ring-hairline"
          >
            <FileText className="size-3.5 shrink-0 text-fg-subtle" />
            <span className="min-w-0 flex-1 truncate text-body text-fg">{file.name}</span>
            <span className={cn('flex shrink-0 items-center gap-1 text-caption', st.className)}>
              {st.icon}
              {st.label}
            </span>
            <Button
              size="sm"
              variant="ghost"
              icon={<X />}
              aria-label={`移除 ${file.name}`}
              onClick={() => onRemove(index)}
            />
          </div>
        );
      })}
      <FileDropZone
        accept=".txt,.log,.csv,.json,.out"
        multiple
        loading={parsing}
        description={logFiles.length === 0 ? '拖入实验日志，或点击选择' : '继续添加日志'}
        hint=".log .txt .csv .json .out，可多选"
        onFilesContent={onFilesContent}
      />
    </div>
  );
});

export { AddExperimentModal };
