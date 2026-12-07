import { useEffect, useState } from 'react';
import { Mail, Plug, Trash2 } from 'lucide-react';
import type { EmailConfig, EmailSyncDays } from '@shared/types';
import { Button, Field, Input, PasswordInput, Select, Switch, confirm, toast } from '@renderer/ui';
import { SettingsSection } from './SettingsSection';

const DEFAULT_EMAIL_CONFIG: EmailConfig = {
  host: '',
  port: 993,
  username: '',
  password: '',
  ssl: 1,
  sync_days: 30,
};

const SYNC_DAYS_OPTIONS: Array<{ label: string; value: `${EmailSyncDays}` }> = [
  { label: '最近 7 天', value: '7' },
  { label: '最近 30 天', value: '30' },
  { label: '最近 90 天', value: '90' },
  { label: '最近 180 天', value: '180' },
  { label: '最近 1 年', value: '365' },
];

type Errors = Partial<Record<'host' | 'port' | 'username' | 'password', string>>;

function validate(v: EmailConfig): Errors {
  const e: Errors = {};
  if (!v.host.trim()) e.host = '请输入 IMAP 主机地址';
  if (!v.port || v.port < 1 || v.port > 65535) e.port = '端口范围 1–65535';
  if (!v.username.trim()) e.username = '请输入用户名';
  if (!v.password) e.password = '请输入密码';
  return e;
}

export function EmailConfigSection(): React.ReactElement {
  const [values, setValues] = useState<EmailConfig | null>(null);
  const [hasConfig, setHasConfig] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.api.db.emailConfig
      .get()
      .then((config) => {
        if (cancelled) return;
        setValues(config ? { ...DEFAULT_EMAIL_CONFIG, ...config } : DEFAULT_EMAIL_CONFIG);
        setHasConfig(!!config);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setValues(DEFAULT_EMAIL_CONFIG);
        toast.error({ title: '加载邮箱配置失败', description: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const set = <K extends keyof EmailConfig>(key: K, v: EmailConfig[K]): void =>
    setValues((s) => (s ? { ...s, [key]: v } : s));

  const errors = values && showErrors ? validate(values) : {};

  const ensureValid = (): boolean => {
    if (!values) return false;
    setShowErrors(true);
    if (Object.keys(validate(values)).length > 0) {
      toast.error({ title: '请补全必填项' });
      return false;
    }
    return true;
  };

  const handleSave = async (): Promise<void> => {
    if (!values || !ensureValid()) return;
    setSaving(true);
    try {
      await window.api.db.emailConfig.save(values);
      setHasConfig(true);
      toast.success({ title: '邮箱配置已保存' });
    } catch (e: unknown) {
      toast.error({ title: '保存失败', description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (): Promise<void> => {
    if (!values || !ensureValid()) return;
    setTesting(true);
    try {
      const result = await window.api.email.testConnection(values);
      if (result.success) toast.success({ title: '连接成功', description: result.message });
      else toast.error({ title: '连接失败', description: result.message });
    } catch (e: unknown) {
      toast.error({ title: '连接失败', description: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  const handleDelete = (): void => {
    void confirm({
      title: '删除邮箱配置',
      description: '删除后将无法同步投稿邮件，已同步的邮件会保留。',
      confirmText: '删除',
      danger: true,
      onConfirm: async () => {
        try {
          await window.api.db.emailConfig.delete();
          setValues(DEFAULT_EMAIL_CONFIG);
          setHasConfig(false);
          setShowErrors(false);
          toast.success({ title: '邮箱配置已删除' });
        } catch (e: unknown) {
          toast.error({ title: '删除失败', description: e instanceof Error ? e.message : String(e) });
        }
      },
    });
  };

  return (
    <SettingsSection
      id="email"
      title="投稿邮箱"
      icon={<Mail />}
      description="通过 IMAP 同步审稿意见和录用通知，并按项目归类。"
      loading={!values}
      footer={
        <>
          {hasConfig && (
            <Button variant="ghost-danger" icon={<Trash2 />} onClick={handleDelete} className="mr-auto">
              删除配置
            </Button>
          )}
          <Button icon={<Plug />} loading={testing} onClick={() => void handleTest()}>
            测试连接
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void handleSave()}>
            保存
          </Button>
        </>
      }
    >
      {values && (
        <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-4">
          <Field label="IMAP 主机" required error={errors.host}>
            {(id) => (
              <Input
                id={id}
                placeholder="imap.example.com"
                value={values.host}
                invalid={!!errors.host}
                onChange={(e) => set('host', e.target.value)}
              />
            )}
          </Field>
          <Field label="端口" required error={errors.port}>
            {(id) => (
              <Input
                id={id}
                type="number"
                min={1}
                max={65535}
                className="pp-num"
                value={values.port}
                invalid={!!errors.port}
                onChange={(e) => set('port', Number(e.target.value))}
              />
            )}
          </Field>
          <Field label="用户名" required error={errors.username}>
            {(id) => (
              <Input
                id={id}
                placeholder="user@example.com"
                autoComplete="off"
                value={values.username}
                invalid={!!errors.username}
                onChange={(e) => set('username', e.target.value)}
              />
            )}
          </Field>
          <Field label="SSL / TLS">
            {(id) => (
              <div className="flex h-8 items-center">
                <Switch id={id} checked={values.ssl === 1} onChange={(c) => set('ssl', c ? 1 : 0)} />
              </div>
            )}
          </Field>
          <Field label="密码 / 授权码" required error={errors.password} className="col-span-2">
            {(id) => (
              <PasswordInput
                id={id}
                placeholder="••••••••"
                autoComplete="off"
                value={values.password}
                invalid={!!errors.password}
                onChange={(e) => set('password', e.target.value)}
              />
            )}
          </Field>
          <Field
            label="同步范围"
            hint="只拉取这段时间内的邮件；已入库的邮件不会重复下载和分类。"
            className="col-span-2"
          >
            {(id) => (
              <Select
                id={id}
                className="w-[200px]"
                value={String(values.sync_days ?? 30) as `${EmailSyncDays}`}
                onChange={(v) => set('sync_days', Number(v) as EmailSyncDays)}
                options={SYNC_DAYS_OPTIONS}
              />
            )}
          </Field>
        </div>
      )}
    </SettingsSection>
  );
}
