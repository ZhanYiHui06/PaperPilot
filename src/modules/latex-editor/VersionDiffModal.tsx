import { memo, useCallback, useEffect, useState } from 'react';
import { Button, Modal, Tag, toast } from '@lobehub/ui';
import { Modal as AntModal } from 'antd';
import { FileDiff, RotateCcw, Trash2 } from 'lucide-react';
import { useTheme } from 'antd-style';
import { diffSnapshots } from './diff';
import type { FileDiffEntry } from './diff';
import { useLatexEditorStore } from './store';
import type { LatexVersion } from '@shared/types';

interface VersionDiffModalProps {
  projectId: string;
  version: LatexVersion | null;
  open: boolean;
  onClose: () => void;
  onRestored: () => void;
}

const STATUS_LABELS: Record<FileDiffEntry['status'], string> = {
  added: '新增',
  removed: '删除',
  modified: '修改',
};

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function VersionDiffModalComp({
  projectId,
  version,
  open,
  onClose,
  onRestored,
}: VersionDiffModalProps): React.ReactElement {
  const theme = useTheme();
  const [entries, setEntries] = useState<FileDiffEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const restoring = useLatexEditorStore((s) => s.restoring);
  const restoreVersion = useLatexEditorStore((s) => s.restoreVersion);
  const deleteVersion = useLatexEditorStore((s) => s.deleteVersion);

  // Load the version snapshot and the current project files, then diff them.
  useEffect(() => {
    if (!open || !version) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void (async () => {
      try {
        const [versionFiles, currentFiles] = await Promise.all([
          window.api.db.latexVersions.listFiles(version.id),
          window.api.latex.snapshotProject(projectId),
        ]);
        if (cancelled) return;
        setEntries(diffSnapshots(versionFiles, currentFiles));
        setLoading(false);
      } catch (e) {
        if (cancelled) return;
        setEntries([]);
        setLoadError((e as Error).message);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, version, projectId]);

  const handleRestore = useCallback(() => {
    if (!version) return;
    AntModal.confirm({
      title: '恢复此版本',
      content: `将用「${version.version_label}」的快照覆盖当前工程文件。恢复前会自动把当前工程保存为一个备份版本，需要时可以从版本列表恢复回来。`,
      okText: '恢复',
      okType: 'danger',
      cancelText: '取消',
      centered: true,
      onOk: async () => {
        try {
          await restoreVersion(projectId, version.id);
          toast.success({ title: '版本已恢复', description: '恢复前的工程已自动保存为备份版本' });
          onRestored();
          onClose();
        } catch (e: unknown) {
          toast.error({
            title: '恢复失败',
            description: e instanceof Error ? e.message : String(e),
          });
        }
      },
    });
  }, [version, projectId, restoreVersion, onRestored, onClose]);

  const handleDelete = useCallback(() => {
    if (!version) return;
    AntModal.confirm({
      title: '删除版本',
      content: `确定要删除「${version.version_label}」吗？此操作不可撤销。`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      centered: true,
      onOk: async () => {
        try {
          await deleteVersion(version.id);
          toast.success({ title: '版本已删除' });
          onClose();
        } catch (e: unknown) {
          toast.error({
            title: '删除失败',
            description: e instanceof Error ? e.message : String(e),
          });
        }
      },
    });
  }, [version, deleteVersion, onClose]);

  return (
    <Modal
      open={open}
      title={version ? `版本对比 · ${version.version_label}` : '版本对比'}
      width={720}
      centered
      onCancel={onClose}
      destroyOnHidden
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <Button
            type="text"
            danger
            icon={<Trash2 size={14} />}
            disabled={!version}
            onClick={handleDelete}
          >
            删除版本
          </Button>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={onClose}>关闭</Button>
            <Button
              type="primary"
              icon={<RotateCcw size={14} />}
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
      <div style={{ maxHeight: '60vh', overflowY: 'auto' }}>
        <div
          style={{
            fontSize: 12,
            color: theme.colorTextTertiary,
            marginBottom: 12,
            fontFamily: MONO_FONT,
          }}
        >
          - 版本快照 &nbsp;&nbsp; + 当前文件
        </div>

        {loading && (
          <div style={{ padding: 24, textAlign: 'center', color: theme.colorTextTertiary, fontSize: 13 }}>
            正在对比版本快照…
          </div>
        )}

        {!loading && loadError && (
          <div style={{ padding: 24, textAlign: 'center', color: theme.colorError, fontSize: 13 }}>
            {loadError}
          </div>
        )}

        {!loading && !loadError && entries.length === 0 && (
          <div
            style={{
              padding: 24,
              textAlign: 'center',
              color: theme.colorTextTertiary,
              fontSize: 13,
              fontStyle: 'italic',
            }}
          >
            当前工程文件与该版本快照一致
          </div>
        )}

        {!loading &&
          !loadError &&
          entries.map((entry) => (
            <div
              key={entry.path}
              style={{
                border: `1px solid ${theme.colorBorderSecondary}`,
                borderRadius: 8,
                overflow: 'hidden',
                marginBottom: 12,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 12px',
                  borderBottom: `1px solid ${theme.colorBorderSecondary}`,
                  fontSize: 13,
                }}
              >
                <FileDiff size={14} style={{ color: theme.colorTextTertiary, flexShrink: 0 }} />
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontFamily: MONO_FONT,
                    color: theme.colorText,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={entry.path}
                >
                  {entry.path}
                </span>
                <Tag variant="filled" color="gray" shape="round" size="small">
                  {STATUS_LABELS[entry.status]}
                </Tag>
              </div>
              {entry.binary ? (
                <div style={{ padding: 16, fontSize: 13, color: theme.colorTextTertiary }}>
                  二进制文件，无文本 diff
                </div>
              ) : (
                <pre
                  style={{
                    margin: 0,
                    padding: 16,
                    fontSize: 12,
                    lineHeight: 1.6,
                    fontFamily: MONO_FONT,
                    color: theme.colorText,
                    background: theme.colorFillQuaternary,
                    overflowX: 'auto',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {entry.diff}
                </pre>
              )}
            </div>
          ))}
      </div>
    </Modal>
  );
}

export const VersionDiffModal = memo(VersionDiffModalComp);
