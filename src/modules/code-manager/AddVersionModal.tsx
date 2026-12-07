import { memo, useState, useCallback, useEffect } from 'react';
import { FileText, GitBranch, Info, Upload, X } from 'lucide-react';
import { format } from 'date-fns';
import { Button, Checkbox, Dialog, Field, Input, Segmented, cn, toast } from '@renderer/ui';
import { truncateForSummary, useCodeManagerStore } from './store';
import { FileDropZone } from '@renderer/components/shared/FileDropZone';
import type { CodeVersion, GitCommit } from '@shared/types';

interface AddVersionModalProps {
  projectId: string;
  open: boolean;
  onClose: () => void;
}

type Mode = 'git' | 'manual';

interface UploadedFile {
  name: string;
  content: string;
}

// Generate a unified-style diff between two text contents (line-based LCS).
// Used to compare the current upload with the previous version's file content.
function generateDiff(oldContent: string, newContent: string): string {
  const oldLines = oldContent.split('\n');
  const newLines = newContent.split('\n');
  const m = oldLines.length;
  const n = newLines.length;

  // Build LCS length table
  const lcs: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (oldLines[i - 1] === newLines[j - 1]) {
        lcs[i][j] = lcs[i - 1][j - 1] + 1;
      } else {
        lcs[i][j] = Math.max(lcs[i - 1][j], lcs[i][j - 1]);
      }
    }
  }

  // Backtrack to produce diff entries
  const entries: { type: '+' | '-' | ' '; line: string }[] = [];
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (oldLines[i - 1] === newLines[j - 1]) {
      entries.unshift({ type: ' ', line: oldLines[i - 1] });
      i--;
      j--;
    } else if (lcs[i - 1][j] >= lcs[i][j - 1]) {
      entries.unshift({ type: '-', line: oldLines[i - 1] });
      i--;
    } else {
      entries.unshift({ type: '+', line: newLines[j - 1] });
      j--;
    }
  }
  while (i > 0) {
    entries.unshift({ type: '-', line: oldLines[i - 1] });
    i--;
  }
  while (j > 0) {
    entries.unshift({ type: '+', line: newLines[j - 1] });
    j--;
  }

  // Only output changed lines (skip unchanged context to keep diff concise)
  const result: string[] = [];
  for (const e of entries) {
    if (e.type !== ' ') {
      result.push(`${e.type} ${e.line}`);
    }
  }
  return result.join('\n');
}

function AddVersionModalComp({ projectId, open, onClose }: AddVersionModalProps): React.ReactElement {
  const [mode, setMode] = useState<Mode>('git');
  const [submitting, setSubmitting] = useState(false);

  // Git mode state
  const [selectedHashes, setSelectedHashes] = useState<Set<string>>(new Set());

  // Manual mode state
  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null);
  const [versionLabel, setVersionLabel] = useState('');

  const addVersion = useCodeManagerStore((s) => s.addVersion);
  const gitRepoPath = useCodeManagerStore((s) => s.gitRepoPath);
  const gitCommits = useCodeManagerStore((s) => s.gitCommits);
  const versions = useCodeManagerStore((s) => s.versions);

  // Whether this is the first version for the project (no prior versions exist).
  // The first version summarizes the uploaded file content itself; subsequent
  // versions compare against the latest version's file_content.
  const isFirstVersion = versions.length === 0;

  useEffect(() => {
    if (open) setMode(gitRepoPath ? 'git' : 'manual');
  }, [open, gitRepoPath]);

  const handleClose = (): void => {
    setSelectedHashes(new Set());
    setUploadedFile(null);
    setVersionLabel('');
    setMode('git');
    onClose();
  };

  // --- Git mode handlers ---
  const toggleCommit = useCallback((hash: string) => {
    setSelectedHashes((prev) => {
      const next = new Set(prev);
      if (next.has(hash)) next.delete(hash);
      else next.add(hash);
      return next;
    });
  }, []);

  const selectAllCommits = () => {
    setSelectedHashes(new Set(gitCommits.map((c) => c.hash)));
  };

  const deselectAllCommits = () => {
    setSelectedHashes(new Set());
  };

  // --- Manual mode handlers ---
  const handleFileUpload = useCallback((content: string, fileName: string) => {
    setUploadedFile({ name: fileName, content });
  }, []);

  const removeFile = () => {
    setUploadedFile(null);
  };

  // --- Submit handlers ---
  const handleGitSubmit = async (): Promise<void> => {
    if (!gitRepoPath) {
      toast.warning({ title: '未配置 Git 仓库', description: '请先在设置中配置 Git 仓库路径' });
      return;
    }
    if (selectedHashes.size === 0) {
      toast.warning({ title: '请选择要记录的提交' });
      return;
    }

    setSubmitting(true);
    let successCount = 0;
    let failCount = 0;

    try {
      // Process selected commits in order (newest first as gitCommits is sorted)
      const commitsToRecord = gitCommits.filter((c) => selectedHashes.has(c.hash));
      for (const commit of commitsToRecord) {
        try {
          const partial: Partial<CodeVersion> = {
            project_id: projectId,
            version_label: commit.message.split('\n')[0].slice(0, 120) || commit.hash.slice(0, 8),
            git_commit_hash: commit.hash,
          };

          // Get diff for this commit
          try {
            const diff = await window.api.git.getDiff(gitRepoPath, `${commit.hash}~1`, commit.hash);
            if (diff.trim()) {
              partial.diff_text = diff;
              try {
                partial.ai_summary = await window.api.llm.summarize('code', diff);
              } catch {
                // Non-fatal: keep diff_text even if summary fails
              }
            }
          } catch {
            // Diff might fail for initial commit — record without diff
          }

          await addVersion(partial);
          successCount++;
        } catch {
          failCount++;
        }
      }

      if (successCount > 0) {
        toast.success({
          title: `已记录 ${successCount} 个版本`,
          description: failCount > 0 ? `${failCount} 个提交记录失败` : undefined,
        });
      } else {
        toast.error({ title: '记录失败', description: '所有提交均记录失败' });
      }
      handleClose();
    } catch (e: unknown) {
      toast.error({
        title: '记录失败',
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualSubmit = async (): Promise<void> => {
    if (!uploadedFile) {
      toast.warning({ title: '请上传代码文件' });
      return;
    }
    if (!versionLabel.trim()) {
      toast.warning({ title: '请输入版本名称' });
      return;
    }

    setSubmitting(true);
    try {
      const partial: Partial<CodeVersion> = {
        project_id: projectId,
        version_label: versionLabel.trim(),
        file_content: uploadedFile.content,
      };

      // versions[] is sorted newest-first, so versions[0] is the previous version.
      const prevContent = versions[0]?.file_content ?? null;
      const diff = prevContent ? generateDiff(prevContent, uploadedFile.content) : '';
      if (prevContent) {
        partial.diff_text = diff;
      }

      // Summarize the diff when there is one; otherwise (first version, or no previous
      // file content to diff against) summarize the uploaded file content itself.
      const source = diff.trim() ? diff : truncateForSummary(uploadedFile.content);
      try {
        partial.ai_summary = await window.api.llm.summarize('code', source);
      } catch {
        // Non-fatal: persist the version even if the summary fails
      }

      await addVersion(partial);
      toast.success({ title: '版本已记录' });
      handleClose();
    } catch (e: unknown) {
      toast.error({
        title: '记录失败',
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (): void => {
    if (mode === 'git') {
      void handleGitSubmit();
    } else {
      void handleManualSubmit();
    }
  };

  const canSubmit = mode === 'git' ? selectedHashes.size > 0 : !!uploadedFile && versionLabel.trim().length > 0;

  const allSelected = gitCommits.length > 0 && selectedHashes.size === gitCommits.length;

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="记录代码版本"
      size="md"
      footer={
        <>
          <Button onClick={handleClose}>取消</Button>
          <Button variant="primary" loading={submitting} disabled={!canSubmit} onClick={handleSubmit}>
            {mode === 'git'
              ? selectedHashes.size > 0
                ? `记录 ${selectedHashes.size} 个提交`
                : '记录提交'
              : '记录版本'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented<Mode>
          aria-label="记录方式"
          className="self-start"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'git', label: '从 Git 提交', icon: <GitBranch /> },
            { value: 'manual', label: '上传代码文件', icon: <Upload /> },
          ]}
        />

        {mode === 'git' &&
          (!gitRepoPath ? (
            <div className="rounded-md bg-elevated px-4 py-6 text-center text-body text-fg-muted ring-1 ring-hairline">
              还没有连接 Git 仓库。请在 设置 › 存储位置 中指定默认代码仓库，或改用「上传代码文件」。
            </div>
          ) : gitCommits.length === 0 ? (
            <div className="rounded-md bg-elevated px-4 py-6 text-center text-body text-fg-muted ring-1 ring-hairline">
              这个仓库还没有提交记录。
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-caption text-fg-muted">
                  最近 {gitCommits.length} 条提交 · 每个选中的提交会成为一个版本
                </span>
                <Button size="sm" variant="ghost" onClick={allSelected ? deselectAllCommits : selectAllCommits}>
                  {allSelected ? '取消全选' : '全选'}
                </Button>
              </div>
              <div className="max-h-[320px] overflow-y-auto rounded-md ring-1 ring-line">
                {gitCommits.map((commit: GitCommit) => {
                  const isSelected = selectedHashes.has(commit.hash);
                  return (
                    <div
                      key={commit.hash}
                      className={cn(
                        'flex cursor-pointer items-start gap-3 border-b border-hairline px-3 py-2.5 transition-colors duration-100 last:border-b-0',
                        isSelected ? 'bg-tint' : 'hover:bg-elevated',
                      )}
                      onClick={() => toggleCommit(commit.hash)}
                    >
                      <span className="mt-0.5" onClick={(e) => e.stopPropagation()}>
                        <Checkbox checked={isSelected} onChange={() => toggleCommit(commit.hash)} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-body font-medium text-fg-strong">
                          {commit.message.split('\n')[0]}
                        </div>
                        <div className="mt-0.5 flex gap-2 text-caption text-fg-muted">
                          <code className="font-mono">{commit.hash.slice(0, 8)}</code>
                          <span>{commit.author}</span>
                          <span className="pp-num">{format(new Date(commit.date), 'MM-dd HH:mm')}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

        {mode === 'manual' && (
          <>
            <Field label="版本名称" required>
              {(id) => (
                <Input
                  id={id}
                  value={versionLabel}
                  onChange={(e) => setVersionLabel(e.target.value)}
                  placeholder="如 基线模型训练 v1"
                  maxLength={120}
                />
              )}
            </Field>
            <Field label="代码文件" required>
              {() =>
                !uploadedFile ? (
                  <FileDropZone
                    accept=".py,.js,.ts,.java,.cpp,.c,.h,.rs,.go,.rb,.txt,.md"
                    description="拖入代码文件，或点击选择"
                    hint="上传当前版本的代码，系统会与上一个版本对比"
                    onFileContent={handleFileUpload}
                  />
                ) : (
                  <div className="flex h-9 items-center gap-2 rounded-sm bg-elevated pr-1 pl-3 ring-1 ring-hairline">
                    <FileText className="size-3.5 shrink-0 text-fg-subtle" />
                    <span className="min-w-0 flex-1 truncate text-body text-fg">{uploadedFile.name}</span>
                    <Button size="sm" variant="ghost" icon={<X />} aria-label="移除文件" onClick={removeFile} />
                  </div>
                )
              }
            </Field>
            <p className="m-0 flex gap-2 text-caption text-fg-muted">
              <Info className="mt-px size-3.5 shrink-0 text-info" />
              {isFirstVersion
                ? '第一个版本没有可对比的上一版，AI 会直接总结上传的代码；之后的版本会与上一版对比并总结变更。'
                : '会与上一个版本的代码对比生成 diff，再由 AI 总结变更。'}
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}

export const AddVersionModal = memo(AddVersionModalComp);
