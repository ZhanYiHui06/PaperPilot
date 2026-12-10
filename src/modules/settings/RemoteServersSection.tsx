import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { Check, Copy, Download, MoreHorizontal, Pencil, Plus, RefreshCw, Server, Trash2 } from 'lucide-react';
import { Badge, Button, Checkbox, Dialog, Field, Input, Menu, Switch, confirm, toast } from '@renderer/ui';
import type { Project, RemoteServer, RemoteServerInput, RemoteSyncResult } from '@shared/types';
import { ipcErrorMessage, useExternalChangeStore } from '@renderer/stores/externalChangeStore';
import { useProjectStore } from '@renderer/stores/projectStore';
import { SettingsSection } from './SettingsSection';

function ago(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? ts : formatDistanceToNow(d, { addSuffix: true, locale: zhCN });
}

/** One line on what a sync did, for the toast. */
export function describeSync(r: RemoteSyncResult): string {
  const parts: string[] = [];
  if (r.applied) parts.push(`导入 ${r.applied} 条`);
  if (r.held) parts.push(`${r.held} 条有冲突，等你处理`);
  if (r.rejected) parts.push(`${r.rejected} 条格式不对，已退回`);
  if (r.paused) parts.push(`${r.paused} 条因「允许 agent 写入」关闭而留在服务器上`);
  if (r.waiting_newer) parts.push(`${r.waiting_newer} 条需要更新 PaperPilot 才能导入`);
  return parts.length ? parts.join('，') : '没有新的改动';
}

/** Commands to run on the server so its agent can record into the outbox. */
function agentSnippet(server: RemoteServer): string {
  const py = server.python;
  return [
    '# Claude Code（在服务器上运行一次）',
    `claude mcp add --transport stdio --scope user paperpilot-outbox -- ${py} ~/.paperpilot/bin/pp-outbox mcp`,
    '',
    '# 其他支持 MCP 的 agent：stdio 服务器，命令如下',
    `${py} ~/.paperpilot/bin/pp-outbox mcp`,
    '',
    '# 训练脚本里也可以直接记录结果',
    `${py} ~/.paperpilot/bin/pp-outbox add-result --experiment <实验ID> --method Ours --metrics "Acc=91.2,F1=88.0"`,
  ].join('\n');
}

const EMPTY: RemoteServerInput = { name: '', ssh_target: '', python: 'python3', project_ids: [], push_manifest: true, enabled: true };

function ServerDialog({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: RemoteServer | null;
  onClose: () => void;
  onSaved: (s: RemoteServer, isNew: boolean) => void;
}): React.ReactElement {
  const [projects, setProjects] = useState<Project[]>([]);
  const [form, setForm] = useState<RemoteServerInput>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    window.api.db.projects
      .list()
      .then(setProjects)
      .catch(() => setProjects([]));
    setError(null);
    setForm(
      initial
        ? {
            name: initial.name,
            ssh_target: initial.ssh_target,
            python: initial.python,
            project_ids: initial.project_ids,
            push_manifest: initial.push_manifest,
            enabled: initial.enabled,
          }
        : EMPTY,
    );
  }, [open, initial]);

  const set = <K extends keyof RemoteServerInput>(k: K, v: RemoteServerInput[K]): void => setForm((f) => ({ ...f, [k]: v }));
  const toggleProject = (id: string, on: boolean): void =>
    set('project_ids', on ? [...form.project_ids, id] : form.project_ids.filter((p) => p !== id));

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      const saved = await window.api.remote.save(form, initial?.id);
      onSaved(saved, !initial);
    } catch (e) {
      setError(ipcErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={false}
      title={initial ? '编辑远程服务器' : '添加远程服务器'}
      description="PaperPilot 用这台电脑上的 ssh 免密登录服务器，不保存任何密码。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={!form.name.trim() || !form.ssh_target.trim()}
            onClick={() => void save()}
          >
            保存
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="名称" required hint="显示为改动的来源，例如 gpu01。">
          {(id) => <Input id={id} value={form.name} maxLength={60} onChange={(e) => set('name', e.target.value)} />}
        </Field>
        <Field
          label="SSH 主机"
          required
          hint="~/.ssh/config 里的别名，或 user@host。跳板机、端口等请写在 ~/.ssh/config 里。"
        >
          {(id) => (
            <Input
              id={id}
              value={form.ssh_target}
              placeholder="me@gpu01.lab.edu"
              spellCheck={false}
              onChange={(e) => set('ssh_target', e.target.value)}
            />
          )}
        </Field>
        <Field label="Python 命令" hint="服务器上的 Python 3.6 或更新版本。">
          {(id) => (
            <Input
              id={id}
              value={form.python ?? ''}
              placeholder="python3"
              spellCheck={false}
              onChange={(e) => set('python', e.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <div className="text-body font-medium text-fg">允许写入的项目</div>
          <p className="m-0 text-caption text-fg-muted">
            服务器只能看到这些项目和其中实验的名称与 ID，也只能往这些项目里写。
          </p>
          <div className="mt-1 flex max-h-44 flex-col gap-1.5 overflow-y-auto rounded-sm border border-hairline p-2.5">
            {projects.length === 0 ? (
              <span className="text-caption text-fg-subtle">还没有项目</span>
            ) : (
              projects.map((p) => (
                <Checkbox
                  key={p.id}
                  checked={form.project_ids.includes(p.id)}
                  onChange={(v) => toggleProject(p.id, v)}
                >
                  {p.title}
                </Checkbox>
              ))
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <label htmlFor="remote-manifest" className="text-body font-medium text-fg">
              推送项目快照
            </label>
            <p className="m-0 mt-0.5 max-w-[48ch] text-caption text-fg-muted">
              每次同步后把上面项目的名称、实验名称和 ID 发到服务器，agent 才能找到要更新的实验。不含结果、笔记或邮件。
            </p>
          </div>
          <Switch id="remote-manifest" checked={form.push_manifest !== false} onChange={(v) => set('push_manifest', v)} />
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <label htmlFor="remote-enabled" className="text-body font-medium text-fg">
              自动同步
            </label>
            <p className="m-0 mt-0.5 text-caption text-fg-muted">打开 PaperPilot 时和之后每 5 分钟同步一次。</p>
          </div>
          <Switch id="remote-enabled" checked={form.enabled !== false} onChange={(v) => set('enabled', v)} />
        </div>
        {error && <p className="m-0 text-caption text-danger">{error}</p>}
      </div>
    </Dialog>
  );
}

function ServerRow({
  server,
  bundled,
  projectNames,
  onEdit,
  onChanged,
}: {
  server: RemoteServer;
  bundled: string;
  projectNames: Map<string, string>;
  onEdit: () => void;
  onChanged: () => void;
}): React.ReactElement {
  const bump = useExternalChangeStore((s) => s.bump);
  const [busy, setBusy] = useState<'sync' | 'install' | null>(null);
  const [showAgent, setShowAgent] = useState(false);
  const [copied, setCopied] = useState(false);
  const outdated = server.installed_version !== null && server.installed_version !== bundled;

  const install = async (): Promise<void> => {
    setBusy('install');
    try {
      const { version, result } = await window.api.remote.install(server.id);
      if (result.error) toast.error({ title: `已安装 pp-outbox ${version}，但同步失败`, description: result.error });
      else toast.success({ title: `已在 ${server.name} 上安装 pp-outbox ${version}`, description: describeSync(result) });
      setShowAgent(true);
    } catch (e) {
      toast.error({ title: '安装失败', description: ipcErrorMessage(e) });
    } finally {
      setBusy(null);
      onChanged();
      bump();
    }
  };

  const sync = async (): Promise<void> => {
    setBusy('sync');
    try {
      const r = await window.api.remote.sync(server.id);
      if (r.error) toast.error({ title: `${server.name} 同步失败`, description: r.error });
      else toast.success({ title: `${server.name} 已同步`, description: describeSync(r) });
    } catch (e) {
      toast.error({ title: '同步失败', description: ipcErrorMessage(e) });
    } finally {
      setBusy(null);
      onChanged();
      bump();
    }
  };

  const remove = async (): Promise<void> => {
    const ok = await confirm({
      title: `解绑 ${server.name}？`,
      description: '已经导入的改动会保留，仍可撤销。服务器上的 pp-outbox 和未导入的记录不会被删除，之后重新绑定还能继续导入。',
      confirmText: '解绑',
      danger: true,
    });
    if (!ok) return;
    try {
      await window.api.remote.delete(server.id);
      onChanged();
    } catch (e) {
      toast.error({ title: '解绑失败', description: ipcErrorMessage(e) });
    }
  };

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(agentSnippet(server));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      toast.error({ title: '复制失败', description: String(e) });
    }
  };

  const projects = server.project_ids.map((id) => projectNames.get(id)).filter(Boolean);

  let status: React.ReactNode;
  if (!server.installed_version) status = <span className="text-fg-muted">还没安装 pp-outbox</span>;
  else if (server.last_error) status = <span className="text-danger">{server.last_error}</span>;
  else if (server.last_sync_at) status = <span>上次同步 {ago(server.last_sync_at)}</span>;
  else status = <span>还没同步过</span>;

  return (
    <li className="border-b border-hairline py-3 last:border-b-0" data-testid={`remote-server-${server.name}`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-sm bg-recessed text-fg-muted">
          <Server className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-body font-medium text-fg-strong">{server.name}</span>
            <span className="truncate font-mono text-caption text-fg-subtle">{server.ssh_target}</span>
            {!server.enabled && <Badge>自动同步已关</Badge>}
            {outdated && <Badge tone="warning">工具有更新</Badge>}
          </div>
          <div className="mt-0.5 truncate text-caption text-fg-muted">
            {projects.length ? `项目：${projects.join('、')}` : '还没选项目，服务器写不进任何项目'}
          </div>
          <div className="mt-0.5 text-caption text-fg-subtle">
            {status}
            {server.waiting_newer > 0 && (
              <span className="text-warning"> · {server.waiting_newer} 条记录需要更新 PaperPilot 才能导入</span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!server.installed_version || outdated ? (
            <Button size="sm" icon={<Download />} loading={busy === 'install'} disabled={busy !== null} onClick={() => void install()}>
              {outdated ? '更新工具' : '安装工具'}
            </Button>
          ) : (
            <Button size="sm" icon={<RefreshCw />} loading={busy === 'sync'} disabled={busy !== null} onClick={() => void sync()}>
              同步
            </Button>
          )}
          <Menu
            trigger={<Button size="sm" variant="ghost" icon={<MoreHorizontal />} aria-label="更多" disabled={busy !== null} />}
            items={[
              { key: 'edit', label: '编辑', icon: <Pencil />, onSelect: onEdit },
              ...(server.installed_version
                ? [
                    { key: 'reinstall', label: '重新安装工具', icon: <Download />, onSelect: () => void install() },
                    { key: 'agent', label: showAgent ? '收起 agent 配置' : '在服务器上接入 agent', icon: <Copy />, onSelect: () => setShowAgent((v) => !v) },
                  ]
                : []),
              { key: 'delete', label: '解绑', icon: <Trash2 />, danger: true, onSelect: () => void remove() },
            ]}
          />
        </div>
      </div>
      {showAgent && server.installed_version && (
        <div className="mt-3 ml-10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption text-fg-muted">在服务器上运行，让那里的 agent 把实验记到 PaperPilot：</span>
            <Button size="sm" variant="ghost" icon={copied ? <Check /> : <Copy />} onClick={() => void copy()}>
              {copied ? '已复制' : '复制'}
            </Button>
          </div>
          <pre className="m-0 mt-1.5 overflow-auto rounded-sm bg-recessed p-3 font-mono text-caption break-all whitespace-pre-wrap text-fg-strong">
            {agentSnippet(server)}
          </pre>
        </div>
      )}
    </li>
  );
}

/**
 * GPU servers whose agents and training scripts record experiments into a
 * local outbox there; PaperPilot pulls it over ssh. Nothing is hosted.
 */
export function RemoteServersSection(): React.ReactElement {
  const storeProjects = useProjectStore((s) => s.projects);
  const [projects, setProjects] = useState<Project[]>(storeProjects);
  const [servers, setServers] = useState<RemoteServer[] | null>(null);
  const [bundled, setBundled] = useState('');
  const [editing, setEditing] = useState<RemoteServer | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, all] = await Promise.all([window.api.remote.list(), window.api.db.projects.list()]);
      setProjects(all);
      setServers(list.servers);
      setBundled(list.bundled_version);
    } catch (e) {
      setServers([]);
      toast.error({ title: '读取远程服务器失败', description: ipcErrorMessage(e) });
    }
  }, []);

  useEffect(() => {
    void load();
    return window.api.remote.onSynced(() => void load());
  }, [load]);

  const projectNames = useMemo(() => new Map(projects.map((p) => [p.id, p.title])), [projects]);

  return (
    <SettingsSection
      id="remote"
      title="远程服务器"
      icon={<Server />}
      loading={servers === null}
      description={
        <>
          在 GPU 服务器上跑实验时，那里的 agent 或训练脚本可以把实验记进服务器上的 pp-outbox，PaperPilot 再通过你自己的 SSH
          取回来。不经过任何第三方服务器。导入的改动和本机 agent 一样会标出来，可以撤销；「允许 agent 写入」关闭时不会导入。
        </>
      }
      footer={
        <Button
          size="sm"
          icon={<Plus />}
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          添加服务器
        </Button>
      }
    >
      {servers && servers.length === 0 ? (
        <p className="m-0 text-caption text-fg-subtle">还没有绑定服务器。</p>
      ) : (
        <ul className="m-0 -my-3 list-none p-0">
          {servers?.map((s) => (
            <ServerRow
              key={s.id}
              server={s}
              bundled={bundled}
              projectNames={projectNames}
              onEdit={() => {
                setEditing(s);
                setDialogOpen(true);
              }}
              onChanged={() => void load()}
            />
          ))}
        </ul>
      )}
      <ServerDialog
        open={dialogOpen}
        initial={editing}
        onClose={() => setDialogOpen(false)}
        onSaved={(saved, isNew) => {
          setDialogOpen(false);
          void load();
          if (isNew) toast.success({ title: `已添加 ${saved.name}`, description: '下一步：点「安装工具」把 pp-outbox 装到服务器上。' });
        }}
      />
    </SettingsSection>
  );
}
