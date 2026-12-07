import { useEffect, useState } from "react";
import { Button, Dialog, Field, Input, toast } from "@renderer/ui";
import { useLatexEditorStore } from "./store";

interface SaveVersionModalProps {
  projectId: string;
  open: boolean;
  onClose: () => void;
}

export function SaveVersionModal({
  projectId,
  open,
  onClose,
}: SaveVersionModalProps): React.ReactElement {
  const [label, setLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const saveVersion = useLatexEditorStore((s) => s.saveVersion);
  const editorContent = useLatexEditorStore((s) => s.editorContent);

  useEffect(() => {
    if (open) setLabel("");
  }, [open]);

  const submit = async (): Promise<void> => {
    const value = label.trim();
    if (!value) return;
    setSubmitting(true);
    try {
      await saveVersion(projectId, value, editorContent);
      toast.success({
        title: "版本已记录",
        description: "AI 摘要将在后台生成",
      });
      onClose();
    } catch (e: unknown) {
      toast.error({
        title: "记录版本失败",
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="记录版本"
      description="为整个工程拍一张快照，之后可以对比或恢复。"
      size="sm"
      dismissible={!submitting}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={!label.trim()}
            onClick={() => void submit()}
          >
            记录版本
          </Button>
        </>
      }
    >
      <Field
        label="版本名称"
        required
        hint="记录后会调用 AI 模型生成本次改动摘要。"
      >
        {(id) => (
          <Input
            id={id}
            value={label}
            autoFocus
            maxLength={120}
            placeholder="如：初稿 / 投稿前修订 / camera-ready"
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
            }}
          />
        )}
      </Field>
    </Dialog>
  );
}
