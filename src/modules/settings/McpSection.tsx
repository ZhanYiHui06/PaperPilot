import { useEffect, useMemo, useState } from 'react';
import { Bot, Check, Copy } from 'lucide-react';
import { Badge, Button, Select, toast } from '@renderer/ui';
import { mcpClientSnippets, type McpClientId, type McpLaunch } from '@shared/mcpClientConfig';
import { SettingsSection } from './SettingsSection';

/**
 * Agent access: shows the config each agent client needs to start PaperPilot's
 * MCP server on this machine. Nothing here is saved; the server is read-only.
 */
export function McpSection(): React.ReactElement {
  const [launch, setLaunch] = useState<McpLaunch | null>(null);
  const [client, setClient] = useState<McpClientId>('claude-code');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.api.mcp
      .getLaunch()
      .then((l) => {
        if (!cancelled) setLaunch(l);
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
      loading={!launch}
      description={
        <>
          让 Claude Code、Cursor 等 AI agent 通过 MCP 读取这里的项目、实验和投稿进度。服务在本机运行，数据不会离开这台电脑。
        </>
      }
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-body font-medium text-fg">
          客户端
          <Badge tone="neutral">当前只读</Badge>
        </div>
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
