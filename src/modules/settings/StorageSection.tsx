import { useEffect, useState } from 'react';
import { FolderOpen, HardDrive, RotateCcw } from 'lucide-react';
import { Badge, Button, toast } from '@renderer/ui';
import { SettingsSection } from './SettingsSection';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

interface PathRowProps {
  label: string;
  hint: React.ReactNode;
  path: string;
  badge?: React.ReactNode;
  busy: boolean;
  onPick: () => void;
  onReset?: () => void;
}

function PathRow({ label, hint, path, badge, busy, onPick, onReset }: PathRowProps): React.ReactElement {
  return (
    <div className="flex items-start gap-4 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-body font-medium text-fg">
          {label}
          {badge}
        </div>
        <div
          className="mt-1 truncate rounded-xs font-mono text-caption text-fg-strong"
          title={path || undefined}
        >
          {path || <span className="font-sans text-fg-subtle">未设置</span>}
        </div>
        <p className="m-0 mt-1 text-caption text-fg-muted">{hint}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        {onReset && (
          <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={onReset} disabled={busy}>
            恢复默认
          </Button>
        )}
        <Button size="sm" icon={<FolderOpen />} loading={busy} onClick={onPick}>
          选择…
        </Button>
      </div>
    </div>
  );
}

/** Where things live on disk. Picking a folder saves it right away. */
export function StorageSection(): React.ReactElement {
  const [gitPath, setGitPath] = useState<string | null>(null);
  const [latex, setLatex] = useState<{ path: string; isCustom: boolean } | null>(null);
  const [busy, setBusy] = useState<'git' | 'latex' | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([window.api.db.gitConfig.get(), window.api.latex.getStoragePath()])
      .then(([git, storage]) => {
        if (cancelled) return;
        setGitPath(git?.default_repo_path ?? '');
        setLatex(storage);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setGitPath('');
        setLatex({ path: '', isCustom: false });
        toast.error({ title: '加载存储设置失败', description: errorText(e) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pickGit = async (): Promise<void> => {
    setBusy('git');
    try {
      const dir = await window.api.dialog.openDirectory();
      if (!dir) return;
      await window.api.db.gitConfig.save({ default_repo_path: dir });
      setGitPath(dir);
      toast.success({ title: '默认仓库路径已更新' });
    } catch (e) {
      toast.error({ title: '保存失败', description: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const setLatexPath = async (dir: string | null): Promise<void> => {
    setBusy('latex');
    try {
      const result = await window.api.latex.setStoragePath(dir);
      setLatex(result);
      toast.success({ title: dir ? 'LaTeX 存储路径已更新' : '已恢复默认存储路径' });
    } catch (e) {
      toast.error({ title: '保存失败', description: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const pickLatex = async (): Promise<void> => {
    const dir = await window.api.dialog.openDirectory().catch(() => null);
    if (dir) await setLatexPath(dir);
  };

  return (
    <SettingsSection id="storage" title="存储位置" icon={<HardDrive />} loading={gitPath === null || !latex}>
      {latex && gitPath !== null && (
        <div className="divide-y divide-hairline">
          <PathRow
            label="默认代码仓库"
            hint="记录代码版本时默认读取这个 Git 仓库。"
            path={gitPath}
            busy={busy === 'git'}
            onPick={() => void pickGit()}
          />
          <PathRow
            label="LaTeX 项目"
            badge={<Badge>{latex.isCustom ? '自定义' : '默认'}</Badge>}
            hint="导入的 LaTeX 模板会解压到这里，每个项目一个子目录。"
            path={latex.path}
            busy={busy === 'latex'}
            onPick={() => void pickLatex()}
            onReset={latex.isCustom ? () => void setLatexPath(null) : undefined}
          />
        </div>
      )}
    </SettingsSection>
  );
}
