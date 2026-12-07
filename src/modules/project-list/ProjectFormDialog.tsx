import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjectStore } from '@renderer/stores/projectStore';
import { Button, Dialog, Field, Input, TagInput, Textarea, toast } from '@renderer/ui';
import type { Project } from '@shared/types';

interface ProjectFormDialogProps {
  open: boolean;
  onClose: () => void;
  /** Present → edit this project; absent → create a new one. */
  project?: Project | null;
}

interface Values {
  title: string;
  description: string;
  target_venue: string;
  tags: string[];
}

const EMPTY: Values = { title: '', description: '', target_venue: '', tags: [] };

function fromProject(p: Project): Values {
  return {
    title: p.title,
    description: p.description ?? '',
    target_venue: p.target_venue ?? '',
    tags: p.tags ?? [],
  };
}

export function ProjectFormDialog({ open, onClose, project }: ProjectFormDialogProps): React.ReactElement {
  const isEdit = !!project;
  const createProject = useProjectStore((s) => s.createProject);
  const updateProject = useProjectStore((s) => s.updateProject);
  const navigate = useNavigate();
  const [values, setValues] = useState<Values>(EMPTY);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setValues(project ? fromProject(project) : EMPTY);
      setTouched(false);
    }
  }, [open, project]);

  const set = <K extends keyof Values>(key: K, v: Values[K]): void => setValues((s) => ({ ...s, [key]: v }));
  const titleError = touched && !values.title.trim() ? '请输入论文标题' : undefined;

  const submit = async (e?: React.FormEvent): Promise<void> => {
    e?.preventDefault();
    setTouched(true);
    if (!values.title.trim()) return;
    setSaving(true);
    try {
      if (project) {
        await updateProject(project.id, {
          title: values.title.trim(),
          description: values.description.trim() || null,
          target_venue: values.target_venue.trim() || null,
          tags: values.tags,
        });
        toast.success({ title: '项目信息已更新' });
        onClose();
      } else {
        const created = await createProject({
          title: values.title.trim(),
          description: values.description.trim() || undefined,
          target_venue: values.target_venue.trim() || undefined,
          tags: values.tags,
        });
        toast.success({ title: '项目已创建' });
        onClose();
        void navigate(`/project/${created.id}`);
      }
    } catch (err) {
      toast.error({ title: isEdit ? '保存失败' : '创建失败', description: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isEdit ? '编辑项目信息' : '新建项目'}
      description={isEdit ? undefined : '一个项目对应一篇论文，之后的代码、实验、写作和投稿都归在它下面。'}
      size="md"
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>
            {isEdit ? '保存修改' : '创建项目'}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
        <Field label="论文标题" required error={titleError}>
          {(id) => (
            <Input
              id={id}
              autoFocus
              maxLength={200}
              placeholder="输入论文标题"
              value={values.title}
              invalid={!!titleError}
              onChange={(e) => set('title', e.target.value)}
            />
          )}
        </Field>
        <Field label="简介" hint="研究方向、创新点或摘要，显示在项目卡片上。">
          {(id) => (
            <Textarea
              id={id}
              rows={4}
              placeholder="简要描述这篇论文"
              value={values.description}
              onChange={(e) => set('description', e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="目标会议 / 期刊">
            {(id) => (
              <Input
                id={id}
                placeholder="如 CVPR 2026"
                value={values.target_venue}
                onChange={(e) => set('target_venue', e.target.value)}
              />
            )}
          </Field>
          <Field label="关键词" hint="回车或逗号添加">
            {(id) => (
              <TagInput id={id} value={values.tags} onChange={(v) => set('tags', v)} placeholder="如 扩散模型" />
            )}
          </Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
