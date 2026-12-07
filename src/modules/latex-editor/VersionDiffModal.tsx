import { memo, useEffect, useState } from "react";
import { FileDiff, RotateCcw, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Spinner,
  confirm,
  toast,
  type Tone,
} from "@renderer/ui";
import { DiffView } from "@renderer/components/shared/DiffView";
import { diffSnapshots } from "./diff";
import type { FileDiffEntry } from "./diff";
import { useLatexEditorStore } from "./store";
import type { LatexVersion } from "@shared/types";

interface VersionDiffModalProps {
  projectId: string;
  version: LatexVersion | null;
  open: boolean;
  onClose: () => void;
  onRestored: () => void;
}

const STATUS: Record<FileDiffEntry["status"], { label: string; tone: Tone }> = {
  added: { label: "新增", tone: "success" },
  removed: { label: "删除", tone: "danger" },
  modified: { label: "修改", tone: "info" },
};

function VersionDiffModalComp({
  projectId,
  version,
  open,
  onClose,
  onRestored,
}: VersionDiffModalProps): React.ReactElement {
  const [entries, setEntries] = useState<FileDiffEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const restoring = useLatexEditorStore((s) => s.restoring);
  const restoreVersion = useLatexEditorStore((s) => s.restoreVersion);
  const deleteVersion = useLatexEditorStore((s) => s.deleteVersion);

  // Diff the version snapshot (−) against the current project files (+).
  useEffect(() => {
    if (!open || !version) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    Promise.all([
      window.api.db.latexVersions.listFiles(version.id),
      window.api.latex.snapshotProject(projectId),
    ])
      .then(([versionFiles, currentFiles]) => {
        if (!cancelled) setEntries(diffSnapshots(versionFiles, currentFiles));
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setEntries([]);
        setLoadError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, version, projectId]);

  const handleRestore = (): void => {
    if (!version) return;
    void confirm({
      title: `恢复到「${version.version_label}」？`,
      description:
        "快照会覆盖当前工程文件。恢复前会自动把当前工程记录为一个备份版本，随时可以恢复回来。",
      confirmText: "恢复",
      onConfirm: async () => {
        await restoreVersion(projectId, version.id);
        toast.success({
          title: "版本已恢复",
          description: "恢复前的工程已记录为备份版本",
        });
        onRestored();
        onClose();
      },
    });
  };

  const handleDelete = (): void => {
    if (!version) return;
    void confirm({
      title: `删除版本「${version.version_label}」？`,
      description: "此操作不可撤销。",
      confirmText: "删除",
      danger: true,
      onConfirm: async () => {
        await deleteVersion(version.id);
        toast.success({ title: "版本已删除" });
        onClose();
      },
    });
  };

  const counts = entries.reduce<Record<string, number>>(
    (acc, e) => ({ ...acc, [e.status]: (acc[e.status] ?? 0) + 1 }),
    {},
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={version ? `版本对比 · ${version.version_label}` : "版本对比"}
      description={
        <span className="font-mono">
          <span className="text-danger">−</span> 版本快照　
          <span className="text-success">+</span> 当前文件
        </span>
      }
      bodyClassName="max-h-[60vh] overflow-y-auto"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            variant="ghost-danger"
            icon={<Trash2 />}
            disabled={!version}
            onClick={handleDelete}
          >
            删除版本
          </Button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              关闭
            </Button>
            <Button
              variant="primary"
              icon={<RotateCcw />}
              loading={restoring}
              disabled={!version || loading}
              onClick={handleRestore}
            >
              恢复此版本
            </Button>
          </div>
        </div>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-body text-fg-muted">
          <Spinner /> 正在对比版本快照…
        </div>
      ) : loadError ? (
        <EmptyState title="对比失败" description={loadError} />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<FileDiff />}
          title="没有差异"
          description="当前工程文件与该版本快照一致。"
        />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex gap-3 text-caption text-fg-muted">
            <span>{entries.length} 个文件有变化</span>
            {(Object.keys(STATUS) as FileDiffEntry["status"][])
              .filter((k) => counts[k])
              .map((k) => (
                <span key={k} className="pp-num">
                  {STATUS[k].label} {counts[k]}
                </span>
              ))}
          </div>
          {entries.map((entry) => (
            <section
              key={entry.path}
              className="overflow-hidden rounded-md border border-hairline"
            >
              <header className="flex h-9 items-center gap-2 border-b border-hairline bg-elevated px-3">
                <FileDiff className="size-3.5 shrink-0 text-fg-subtle" />
                <span
                  className="min-w-0 flex-1 truncate font-mono text-caption text-fg-strong"
                  title={entry.path}
                >
                  {entry.path}
                </span>
                <Badge tone={STATUS[entry.status].tone}>
                  {STATUS[entry.status].label}
                </Badge>
              </header>
              {entry.binary ? (
                <div className="px-4 py-3 text-caption text-fg-muted">
                  二进制文件，无文本 diff
                </div>
              ) : (
                <DiffView
                  diff={entry.diff}
                  className="max-h-[360px] overflow-y-auto"
                />
              )}
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}

export const VersionDiffModal = memo(VersionDiffModalComp);
