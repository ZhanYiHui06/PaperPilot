import { memo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, FileOutput, ListChecks, PackageOpen } from 'lucide-react';
import { Button, Checkbox, Page, Panel, RadioCards, toast } from '@renderer/ui';
import { matchesPaperTitle } from '../submission-manager/store';
import { exportToJSON, exportToMarkdown, type ExportData } from './exporters';

type ExportFormat = 'json' | 'markdown';

type ExportScope = 'project' | 'progressNodes' | 'codeVersions' | 'experiments' | 'latexVersions' | 'emails' | 'notes';

const SCOPE_OPTIONS: Array<{ label: string; hint: string; value: ExportScope }> = [
  { value: 'project', label: '项目信息', hint: '标题、简介、目标会议、关键词' },
  { value: 'progressNodes', label: '研究进度', hint: '阶段节点与转投分支' },
  { value: 'codeVersions', label: '代码版本', hint: '版本说明、AI 摘要、diff' },
  { value: 'experiments', label: '实验', hint: '设置、结果表与备注' },
  { value: 'latexVersions', label: '写作版本', hint: 'LaTeX 版本记录（不含源文件）' },
  { value: 'emails', label: '投稿邮件', hint: '与本文标题匹配的邮件' },
  { value: 'notes', label: '笔记', hint: 'Markdown 笔记全文（不含图片）' },
];

function DataExportPageComp(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const [format, setFormat] = useState<ExportFormat>('markdown');
  const [scopes, setScopes] = useState<ExportScope[]>(SCOPE_OPTIONS.map((o) => o.value));
  const [exporting, setExporting] = useState(false);

  const toggleScope = (scope: ExportScope, on: boolean): void =>
    setScopes((prev) =>
      on
        ? SCOPE_OPTIONS.map((o) => o.value).filter((v) => v === scope || prev.includes(v))
        : prev.filter((v) => v !== scope),
    );
  const allOn = scopes.length === SCOPE_OPTIONS.length;

  const handleExport = async (): Promise<void> => {
    if (!id) {
      toast.error({ title: '未找到项目 ID' });
      return;
    }
    if (scopes.length === 0) {
      toast.error({ title: '请至少选择一个导出模块' });
      return;
    }
    setExporting(true);
    try {
      const data: ExportData = {};
      // Project title is needed to filter paper-related emails even when
      // "项目信息" is not selected for export.
      let projectTitle = '';
      if (scopes.includes('project') || scopes.includes('emails')) {
        try {
          const project = (await window.api.db.projects.get(id)) ?? undefined;
          projectTitle = project?.title ?? '';
          if (scopes.includes('project')) {
            data.project = project;
          }
        } catch (e) {
          throw new Error('加载项目信息失败: ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      if (scopes.includes('progressNodes')) {
        try {
          data.progressNodes = await window.api.db.progressNodes.list(id);
        } catch (e) {
          throw new Error('加载进度节点失败: ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      if (scopes.includes('codeVersions')) {
        try {
          data.codeVersions = await window.api.db.codeVersions.list(id);
        } catch (e) {
          throw new Error('加载代码版本失败: ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      if (scopes.includes('experiments')) {
        try {
          data.experiments = await window.api.db.experiments.list(id);
        } catch (e) {
          throw new Error('加载实验失败: ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      if (scopes.includes('latexVersions')) {
        try {
          data.latexVersions = await window.api.db.latexVersions.list(id);
        } catch (e) {
          throw new Error('加载 LaTeX 版本失败: ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      if (scopes.includes('emails')) {
        try {
          const emails = await window.api.db.emails.list(id);
          // Same paper-title filter as the submission manager UI
          data.emails = emails.filter((e) => matchesPaperTitle(e, projectTitle));
        } catch (e) {
          throw new Error('加载邮件失败: ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      if (scopes.includes('notes')) {
        try {
          data.notes = await window.api.notes.snapshot(id);
        } catch (e) {
          throw new Error('加载笔记失败: ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      const content = format === 'json' ? exportToJSON(data) : exportToMarkdown(data);
      const ext = format === 'json' ? 'json' : 'md';
      const defaultName = `project-${id}.${ext}`;
      const filters =
        format === 'json' ? [{ name: 'JSON', extensions: ['json'] }] : [{ name: 'Markdown', extensions: ['md'] }];

      let filePath: string | null = null;
      try {
        filePath = await window.api.dialog.saveFile(defaultName, filters);
      } catch (e) {
        throw new Error('选择保存路径失败: ' + (e instanceof Error ? e.message : String(e)));
      }
      if (!filePath) {
        return;
      }

      try {
        // Write to the user-chosen path via the main-process IPC channel.
        // The renderer cannot touch the filesystem directly.
        await window.api.dialog.writeFile(filePath, content);
      } catch (e) {
        throw new Error('写入文件失败: ' + (e instanceof Error ? e.message : String(e)));
      }

      toast.success({ title: '导出成功', description: filePath });
    } catch (e) {
      toast.error({
        title: '导出失败',
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setExporting(false);
    }
  };
  return (
    <Page title="导出" description="把这个项目的数据导出为文件，用于备份、汇报或交给其他工具处理。">
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-4">
        <Panel
          title="内容"
          icon={<ListChecks />}
          extra={
            <Button size="sm" variant="ghost" onClick={() => setScopes(allOn ? [] : SCOPE_OPTIONS.map((o) => o.value))}>
              {allOn ? '全部取消' : '全选'}
            </Button>
          }
        >
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-6 gap-y-4">
            {SCOPE_OPTIONS.map((o) => (
              <Checkbox
                key={o.value}
                className="cursor-pointer items-start [&>:first-child]:mt-0.5"
                checked={scopes.includes(o.value)}
                onChange={(c) => toggleScope(o.value, c)}
              >
                <span className="flex flex-col">
                  <span className="text-body font-medium text-fg-strong">{o.label}</span>
                  <span className="text-caption text-fg-muted">{o.hint}</span>
                </span>
              </Checkbox>
            ))}
          </div>
        </Panel>

        <Panel
          title="格式"
          icon={<FileOutput />}
          footer={
            <>
              <span className="mr-auto text-caption text-fg-muted">
                {scopes.length > 0 ? `${scopes.length} 项内容` : '至少选择一项内容'}
              </span>
              <Button
                variant="primary"
                icon={<Download />}
                loading={exporting}
                disabled={scopes.length === 0}
                onClick={() => void handleExport()}
              >
                导出…
              </Button>
            </>
          }
        >
          <RadioCards<ExportFormat>
            aria-label="导出格式"
            value={format}
            onChange={setFormat}
            options={[
              {
                value: 'markdown',
                label: 'Markdown',
                description: '可读的项目报告，实验结果导出为表格，适合分享和汇报。',
                extra: <span className="font-mono text-caption text-fg-subtle">.md</span>,
              },
              {
                value: 'json',
                label: 'JSON',
                description: '完整的结构化数据，适合备份或交给脚本处理。',
                extra: <span className="font-mono text-caption text-fg-subtle">.json</span>,
              },
            ]}
          />
          <p className="m-0 mt-3 flex items-center gap-1.5 text-caption text-fg-subtle">
            <PackageOpen className="size-3.5" />
            导出只读取数据，不会修改项目。
          </p>
        </Panel>
      </div>
    </Page>
  );
}

export const DataExportPage = memo(DataExportPageComp);
