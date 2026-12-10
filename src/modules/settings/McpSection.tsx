import { useEffect, useMemo, useState } from 'react';
import { Bot, Check, Copy } from 'lucide-react';
import { Button, Select, Switch, toast } from '@renderer/ui';
import type { AgentConfig } from '@shared/types';
import { ipcErrorMessage } from '@renderer/stores/externalChangeStore';
import { mcpClientSnippets, type McpClientId, type McpLaunch } from '@shared/mcpClientConfig';
import { SettingsSection } from './SettingsSection';

/**
 * Agent access: whether agents may write (saved in the database, so the MCP
 * server sees it even when the app is closed), and the config each agent client
 * needs to start PaperPilot's MCP server on this machine.
 */
export function McpSection(): React.ReactElement {
  const [launch, setLaunch] = useState<McpLaunch | null>(null);
  const [client, setClient] = useState<McpClientId>('claude-code');
  const [copied, setCopied] = useState(false);
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([window.api.mcp.getLaunch(), window.api.mcp.getConfig()])
      .then(([l, c]) => {
        if (cancelled) return;
        setLaunch(l);
        setConfig(c);
      })
      .catch((e: unknown) => {
        if (!cancelled) toast.error({ title: '读取 MCP 启动信息失败', description: String(e) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const snippets = useMemo(() => (launch ? mcpClientSnippets(launch) : []), [launch]);
  const snippet = snippets.find((s) => s.id === client) ?? snippets[0];

  const toggleWrites = async (allow: boolean): Promise<void> => {
    setSaving(true);
    try {
      setConfig(await window.api.mcp.setAllowWrites(allow));
    } catch (e) {
      toast.error({ title: '保存失败', description: ipcErrorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  const copy = async (): Promise<void> => {
    if (!snippet) return;
    try {
      await navigator.clipboard.writeText(snippet.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      toast.error({ title: '复制失败', description: String(e) });
    }
  };

  return (
    <SettingsSection
      id="mcp"
      title="Agent 接入 (MCP)"
      icon={<Bot />}
      loading={!launch || !config}
      description={
        <>
          让 Claude Code、Cursor 等 AI agent 通过 MCP 读取和更新这里的项目、实验和投稿进度。服务在本机运行，数据不会离开这台电脑。
        </>
      }
    >
      <div className="flex items-center justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <label htmlFor="agent-writes" className="text-body font-medium text-fg">
            允许 agent 写入
          </label>
          <p className="m-0 mt-0.5 max-w-[56ch] text-caption text-fg-muted">
            打开后，agent 可以新建和更新实验、推进投稿进度，但不能删除任何内容，也不能标记录用或拒稿。每处改动都会标出来，可以在项目概览里撤销。关闭后立即生效。
          </p>
        </div>
        <Switch
          id="agent-writes"
          aria-label="允许 agent 写入"
          checked={config?.allow_writes ?? false}
          disabled={saving}
          onChange={(v) => void toggleWrites(v)}
        />
      </div>
      <div className="mt-4 flex items-center justify-between gap-4">
        <div className="text-body font-medium text-fg">客户端</div>
        <div className="flex items-center gap-2">
          <Select<McpClientId>
            aria-label="Agent 客户端"
            size="sm"
            className="w-44"
            value={client}
            onChange={(v) => {
              setClient(v);
              setCopied(false);
            }}
            options={snippets.map((s) => ({ value: s.id, label: s.name }))}
          />
          <Button size="sm" icon={copied ? <Check /> : <Copy />} onClick={() => void copy()} disabled={!snippet}>
            {copied ? '已复制' : '复制'}
          </Button>
        </div>
      </div>
      {snippet && (
        <>
          <pre className="m-0 mt-3 max-h-72 overflow-auto rounded-sm bg-recessed p-3 font-mono text-caption break-all whitespace-pre-wrap text-fg-strong">
            {snippet.text}
          </pre>
          <p className="m-0 mt-2 text-caption text-fg-muted">{snippet.where}</p>
        </>
      )}
    </SettingsSection>
  );
}
