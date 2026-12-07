import { useEffect, useState } from 'react';
import { Cpu, RefreshCw } from 'lucide-react';
import type { LatexEngineInfo, LatexEngineType } from '@shared/types';
import { Badge, Button, RadioCards, toast } from '@renderer/ui';
import { SettingsSection } from './SettingsSection';

const ENGINES: Array<{ value: LatexEngineType; label: string; hint: string }> = [
  {
    value: 'tectonic',
    label: 'Tectonic',
    hint: '内置，首次编译时自动下载，无需安装 TeX 发行版。不支持显式要求 pdfTeX 的模板（如 AAAI）。',
  },
  { value: 'pdflatex', label: 'pdfLaTeX', hint: '兼容绝大多数会议模板。' },
  { value: 'xelatex', label: 'XeLaTeX', hint: '支持 Unicode 和系统字体，适合中文排版。' },
  { value: 'lualatex', label: 'LuaLaTeX', hint: '可用 Lua 扩展，字体处理灵活。' },
];

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function LatexEngineSection(): React.ReactElement {
  const [engine, setEngine] = useState<LatexEngineType | null>(null);
  const [systemEngines, setSystemEngines] = useState<LatexEngineInfo[]>([]);
  const [detecting, setDetecting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([window.api.latex.getEngineConfig(), window.api.latex.detectSystemEngines()])
      .then(([current, detected]) => {
        if (cancelled) return;
        setEngine(current);
        setSystemEngines(detected);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setEngine('tectonic');
        toast.error({ title: '加载 LaTeX 引擎配置失败', description: errorText(e) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDetect = async (): Promise<void> => {
    setDetecting(true);
    try {
      const detected = await window.api.latex.detectSystemEngines();
      setSystemEngines(detected);
      const n = detected.filter((e) => e.available).length;
      if (n > 0) toast.success({ title: '检测完成', description: `发现 ${n} 个可用的系统引擎` });
      else toast.warning({ title: '未检测到系统 TeX 引擎', description: '请安装 TeX Live / MiKTeX / MacTeX 并加入 PATH' });
    } catch (e) {
      toast.error({ title: '检测失败', description: errorText(e) });
    } finally {
      setDetecting(false);
    }
  };

  const handleChange = async (next: LatexEngineType): Promise<void> => {
    const prev = engine;
    setEngine(next);
    try {
      await window.api.latex.setEngineConfig(next);
      toast.success({ title: `编译引擎已切换为 ${ENGINES.find((e) => e.value === next)?.label ?? next}` });
    } catch (e) {
      setEngine(prev);
      toast.error({ title: '切换失败', description: errorText(e) });
    }
  };

  const byName = new Map(systemEngines.map((e) => [e.name, e]));

  return (
    <SettingsSection
      id="latex"
      title="LaTeX 编译"
      icon={<Cpu />}
      description="系统引擎需要安装 TeX 发行版并加入 PATH。遇到「pdfTeX is required」报错时，请切换到 pdfLaTeX。"
      loading={!engine}
      footer={
        <Button size="sm" icon={<RefreshCw />} loading={detecting} onClick={() => void handleDetect()}>
          重新检测系统引擎
        </Button>
      }
    >
      {engine && (
        <RadioCards
          aria-label="编译引擎"
          value={engine}
          onChange={(v) => void handleChange(v)}
          options={ENGINES.map((e) => {
            const info = byName.get(e.value);
            const builtin = e.value === 'tectonic';
            return {
              value: e.value,
              label: e.label,
              description: info?.version ? `${e.hint} ${info.version}` : e.hint,
              extra: builtin ? (
                <Badge>内置</Badge>
              ) : info?.available ? (
                <Badge tone="success" dot>
                  已安装
                </Badge>
              ) : (
                <Badge variant="outline" className="text-fg-subtle">
                  未安装
                </Badge>
              ),
            };
          })}
        />
      )}
    </SettingsSection>
  );
}
