import { useEffect, useState } from 'react';
import { Sparkles, Zap } from 'lucide-react';
import type { LLMConfig } from '@shared/types';
import { Button, Field, Input, PasswordInput, Select, toast } from '@renderer/ui';
import { SettingsSection } from './SettingsSection';

// ============ Provider 预设 ============
// Base URL 已全网核实，参见各 provider 官方文档
// 所有预设均走 OpenAI ChatCompletions 兼容协议
interface ProviderPreset {
  label: string;
  value: string;
  baseUrl: string;
  defaultModel: string;
  group: 'international' | 'china' | 'local' | 'custom';
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  // 国际
  {
    label: 'OpenAI',
    value: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    group: 'international',
  },
  {
    label: 'Anthropic Claude (OpenAI 兼容层)',
    value: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1/',
    defaultModel: 'claude-sonnet-4-5',
    group: 'international',
  },
  {
    label: 'Google Gemini (OpenAI 兼容)',
    value: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.0-flash',
    group: 'international',
  },
  {
    label: 'Mistral AI',
    value: 'mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    group: 'international',
  },
  {
    label: 'OpenRouter',
    value: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    group: 'international',
  },
  {
    label: 'Together AI',
    value: 'together',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    group: 'international',
  },
  {
    label: 'Groq',
    value: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    group: 'international',
  },
  {
    label: 'Fireworks AI',
    value: 'fireworks',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    defaultModel: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
    group: 'international',
  },
  {
    label: 'GitHub Models',
    value: 'github',
    baseUrl: 'https://models.inference.ai.azure.com',
    defaultModel: 'gpt-4o-mini',
    group: 'international',
  },
  // 国内
  {
    label: 'DeepSeek',
    value: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    group: 'china',
  },
  {
    label: '阿里云百炼 (Qwen)',
    value: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    group: 'china',
  },
  {
    label: '月之暗面 Kimi',
    value: 'moonshot',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    group: 'china',
  },
  {
    label: '智谱 GLM',
    value: 'zhipu',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    group: 'china',
  },
  {
    label: '硅基流动 SiliconFlow',
    value: 'siliconflow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    group: 'china',
  },
  {
    label: '火山方舟 (豆包)',
    value: 'volcengine',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-pro-32k',
    group: 'china',
  },
  {
    label: 'MiniMax',
    value: 'minimax',
    baseUrl: 'https://api.minimax.chat/v1',
    defaultModel: 'abab6.5s-chat',
    group: 'china',
  },
  {
    label: '百度千帆',
    value: 'qianfan',
    baseUrl: 'https://qianfan.baidubce.com/v2',
    defaultModel: 'ernie-4.0-8k-latest',
    group: 'china',
  },
  // 本地
  {
    label: 'Ollama (本地)',
    value: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.1',
    group: 'local',
  },
  // 自定义（OpenAI 兼容协议，用户自填 base URL）
  {
    label: 'OpenAI Compatible (自定义)',
    value: 'openai-compatible',
    baseUrl: '',
    defaultModel: '',
    group: 'custom',
  },
];

const CUSTOM_PROVIDER_VALUE = 'openai-compatible';

const GROUP_LABEL: Record<ProviderPreset['group'], string> = {
  international: '国际',
  china: '国内',
  local: '本地',
  custom: '自定义',
};

const PROVIDER_OPTIONS = PROVIDER_PRESETS.map((p) => ({ value: p.value, label: p.label, group: GROUP_LABEL[p.group] }));

// API key is never bundled — the main process seeds it and the renderer loads it via IPC.
const DEFAULT_LLM_CONFIG: LLMConfig = {
  provider: 'deepseek',
  api_key: '',
  model: 'deepseek-chat',
  base_url: 'https://api.deepseek.com/v1',
};

export function LLMConfigSection(): React.ReactElement {
  const [values, setValues] = useState<LLMConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.api.db.llmConfig
      .get()
      .then((config) => {
        if (!cancelled) setValues({ ...DEFAULT_LLM_CONFIG, ...(config ?? {}) });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setValues(DEFAULT_LLM_CONFIG);
        toast.error({ title: '加载 LLM 配置失败', description: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const set = <K extends keyof LLMConfig>(key: K, v: LLMConfig[K]): void =>
    setValues((s) => (s ? { ...s, [key]: v } : s));

  // Switching provider fills its base URL and default model; loading a saved config does not.
  const handleProviderChange = (provider: string): void => {
    const preset = PROVIDER_PRESETS.find((p) => p.value === provider);
    setValues((s) => (s && preset ? { ...s, provider, base_url: preset.baseUrl, model: preset.defaultModel } : s));
  };

  const handleSave = async (): Promise<void> => {
    if (!values) return;
    setSaving(true);
    try {
      await window.api.db.llmConfig.update(values);
      toast.success({ title: 'LLM 配置已保存' });
    } catch (e: unknown) {
      toast.error({ title: '保存失败', description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (): Promise<void> => {
    setTesting(true);
    try {
      const result = await window.api.llm.testConnection();
      if (result.success) toast.success({ title: '连接成功', description: result.message });
      else toast.error({ title: '连接失败', description: result.message });
    } catch (e: unknown) {
      toast.error({ title: '连接失败', description: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  const isCustom = values?.provider === CUSTOM_PROVIDER_VALUE;

  return (
    <SettingsSection
      id="llm"
      title="AI 模型"
      icon={<Sparkles />}
      description="用于版本摘要和邮件分类。所有服务商均通过 OpenAI 兼容接口调用。"
      loading={!values}
      footer={
        <>
          <Button icon={<Zap />} loading={testing} onClick={() => void handleTest()}>
            测试连接
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void handleSave()}>
            保存
          </Button>
        </>
      }
    >
      {values && (
        <div className="grid grid-cols-2 gap-4">
          <Field label="服务商">
            {(id) => (
              <Select id={id} value={values.provider} onChange={handleProviderChange} options={PROVIDER_OPTIONS} />
            )}
          </Field>
          <Field label="模型">
            {(id) => (
              <Input
                id={id}
                placeholder="deepseek-chat"
                value={values.model}
                onChange={(e) => set('model', e.target.value)}
              />
            )}
          </Field>
          <Field label="API Key" className="col-span-2">
            {(id) => (
              <PasswordInput
                id={id}
                placeholder="sk-…"
                autoComplete="off"
                value={values.api_key}
                onChange={(e) => set('api_key', e.target.value)}
              />
            )}
          </Field>
          {isCustom && (
            <Field label="接口地址" hint="OpenAI 兼容的 base URL，通常以 /v1 结尾。" className="col-span-2">
              {(id) => (
                <Input
                  id={id}
                  placeholder="https://api.example.com/v1"
                  value={values.base_url ?? ''}
                  onChange={(e) => set('base_url', e.target.value)}
                />
              )}
            </Field>
          )}
        </div>
      )}
    </SettingsSection>
  );
}
