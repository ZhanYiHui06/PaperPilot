import { memo, useCallback, useState } from "react";
import {
  ChevronRight,
  File,
  FileCode,
  FileImage,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Button,
  ContextMenu,
  Dialog,
  Input,
  Menu,
  Tooltip,
  cn,
  confirm,
  toast,
  type MenuItemSpec,
} from "@renderer/ui";
import type { LatexFileNode } from "@shared/types";

interface FileTreePanelProps {
  projectId: string;
  files: LatexFileNode[];
  mainFile: string | null;
  activeFile: string | null;
  onFileSelect: (filePath: string) => void;
  onRefresh: () => void;
  onImportZip: (zipPath: string) => void;
}

function FileIcon({ name }: { name: string }): React.ReactElement {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "tex") return <FileCode />;
  if (ext === "bib") return <FileText />;
  if (["png", "jpg", "jpeg", "pdf", "eps", "svg"].includes(ext))
    return <FileImage />;
  return <File />;
}

interface TreeNodeProps {
  node: LatexFileNode;
  depth: number;
  activeFile: string | null;
  onFileSelect: (path: string) => void;
  menuFor: (node: LatexFileNode) => MenuItemSpec[];
}

const TreeNode = memo(function TreeNode({
  node,
  depth,
  activeFile,
  onFileSelect,
  menuFor,
}: TreeNodeProps): React.ReactElement {
  const [expanded, setExpanded] = useState(true);
  const isDir = node.type === "directory";
  const isActive = !isDir && activeFile === node.path;
  const isMain = node.isMain === true;
  const items = menuFor(node);

  return (
    <>
      <ContextMenu items={items}>
        <div
          role="treeitem"
          aria-selected={isActive}
          aria-expanded={isDir ? expanded : undefined}
          tabIndex={0}
          onClick={() =>
            isDir ? setExpanded((v) => !v) : onFileSelect(node.path)
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (isDir) setExpanded((v) => !v);
              else onFileSelect(node.path);
            }
          }}
          style={{ paddingLeft: 6 + depth * 14 }}
          className={cn(
            "group flex h-7 cursor-default items-center gap-1.5 rounded-sm pr-1 text-body outline-none select-none",
            "focus-visible:ring-2 focus-visible:ring-accent-line",
            "[&_svg]:size-3.5 [&_svg]:shrink-0",
            isActive
              ? "bg-tint text-fg-strong"
              : "text-fg hover:bg-tint/60 hover:text-fg-strong",
          )}
        >
          {isDir ? (
            <ChevronRight
              className={cn(
                "text-fg-subtle transition-transform duration-150",
                expanded && "rotate-90",
              )}
            />
          ) : (
            <span className="w-3.5 shrink-0" />
          )}
          <span
            className={cn("flex", isActive ? "text-accent" : "text-fg-muted")}
          >
            {isDir ? (
              expanded ? (
                <FolderOpen />
              ) : (
                <Folder />
              )
            ) : (
              <FileIcon name={node.name} />
            )}
          </span>
          <span
            className={cn("min-w-0 flex-1 truncate", isMain && "font-medium")}
          >
            {node.name}
          </span>
          {isMain && (
            <Tooltip content="主文件">
              <Star className="fill-current text-accent" aria-label="主文件" />
            </Tooltip>
          )}
          <Menu
            items={items}
            trigger={
              <button
                type="button"
                aria-label={`${node.name} 操作`}
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  "flex size-5 items-center justify-center rounded-xs text-fg-muted opacity-0",
                  "group-hover:opacity-100 hover:bg-fill hover:text-fg-strong focus-visible:opacity-100",
                  "data-[popup-open]:opacity-100",
                )}
              >
                <MoreHorizontal />
              </button>
            }
          />
        </div>
      </ContextMenu>
      {isDir &&
        expanded &&
        node.children?.map((child) => (
          <TreeNode
            key={child.path}
            node={child}
            depth={depth + 1}
            activeFile={activeFile}
            onFileSelect={onFileSelect}
            menuFor={menuFor}
          />
        ))}
    </>
  );
});

type NameDialog =
  | { mode: "create"; isDir: boolean }
  | { mode: "rename"; node: LatexFileNode };

function FileTreePanelComp(props: FileTreePanelProps): React.ReactElement {
  const { projectId, files, activeFile, onFileSelect, onRefresh, onImportZip } =
    props;

  const [dialog, setDialog] = useState<NameDialog | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const openCreate = (isDir: boolean) => {
    setName("");
    setDialog({ mode: "create", isDir });
  };

  const submitName = async () => {
    const value = name.trim();
    if (!dialog || !value) return;
    setBusy(true);
    try {
      if (dialog.mode === "create") {
        await window.api.latex.createFile(projectId, value, dialog.isDir);
      } else {
        const p = dialog.node.path;
        const dir = p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "";
        await window.api.latex.renameFile(projectId, p, dir + value);
      }
      setDialog(null);
      onRefresh();
    } catch (e) {
      toast.error({
        title: dialog.mode === "create" ? "创建失败" : "重命名失败",
        description: (e as Error).message,
      });
    } finally {
      setBusy(false);
    }
  };

  const menuFor = useCallback(
    (node: LatexFileNode): MenuItemSpec[] => {
      const isTex =
        node.type === "file" && node.name.toLowerCase().endsWith(".tex");
      const items: MenuItemSpec[] = [];
      if (isTex && !node.isMain) {
        items.push({
          key: "main",
          label: "设为主文件",
          icon: <Star />,
          onSelect: () => {
            window.api.latex
              .setMainFile(projectId, node.path)
              .then(onRefresh)
              .catch((e: Error) =>
                toast.error({
                  title: "设置主文件失败",
                  description: e.message,
                }),
              );
          },
        });
      }
      items.push(
        {
          key: "rename",
          label: "重命名",
          icon: <Pencil />,
          onSelect: () => {
            setName(node.name);
            setDialog({ mode: "rename", node });
          },
        },
        {
          key: "delete",
          label: "删除",
          icon: <Trash2 />,
          danger: true,
          separatorBefore: true,
          onSelect: () => {
            void confirm({
              title: `删除${node.type === "directory" ? "文件夹" : "文件"}「${node.name}」？`,
              description: "此操作不可撤销。",
              confirmText: "删除",
              danger: true,
              onConfirm: async () => {
                await window.api.latex.deleteFile(projectId, node.path);
                onRefresh();
              },
            });
          },
        },
      );
      return items;
    },
    [projectId, onRefresh],
  );

  const importFile = (file: File | undefined) => {
    if (!file) return;
    const zipPath = window.api.latex.getFilePath(file);
    if (zipPath) onImportZip(zipPath);
  };

  const pickZip = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".zip";
    input.onchange = () => importFile(input.files?.[0]);
    input.click();
  };

  const dialogTitle =
    dialog?.mode === "rename"
      ? "重命名"
      : dialog?.mode === "create" && dialog.isDir
        ? "新建文件夹"
        : "新建文件";

  return (
    <div className="flex h-full w-[240px] flex-col bg-canvas">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-hairline pr-1.5 pl-3">
        <span className="text-caption font-medium tracking-wide text-fg-muted uppercase">
          文件
        </span>
        <div className="flex items-center">
          <Tooltip content="新建文件">
            <Button
              variant="ghost"
              size="sm"
              icon={<FilePlus />}
              aria-label="新建文件"
              onClick={() => openCreate(false)}
            />
          </Tooltip>
          <Tooltip content="新建文件夹">
            <Button
              variant="ghost"
              size="sm"
              icon={<FolderPlus />}
              aria-label="新建文件夹"
              onClick={() => openCreate(true)}
            />
          </Tooltip>
        </div>
      </div>

      <div role="tree" className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {files.length === 0 ? (
          <button
            type="button"
            onClick={pickZip}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              importFile(e.dataTransfer.files[0]);
            }}
            className={cn(
              "m-1.5 flex w-[calc(100%-12px)] flex-col items-center gap-2 rounded-md border border-dashed px-3 py-6 text-center",
              "transition-colors duration-150",
              dragOver
                ? "border-accent-line bg-accent-soft text-accent"
                : "border-line-strong text-fg-muted hover:border-accent-line hover:text-fg",
            )}
          >
            <Upload className="size-5" />
            <span className="text-caption leading-relaxed">
              拖入 LaTeX 模板压缩包
              <br />
              或点击选择 .zip 文件
            </span>
          </button>
        ) : (
          files.map((node) => (
            <TreeNode
              key={node.path}
              node={node}
              depth={0}
              activeFile={activeFile}
              onFileSelect={onFileSelect}
              menuFor={menuFor}
            />
          ))
        )}
      </div>

      <Dialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={dialogTitle}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!name.trim()}
              onClick={() => void submitName()}
            >
              {dialog?.mode === "rename" ? "重命名" : "创建"}
            </Button>
          </>
        }
      >
        <Input
          value={name}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submitName();
          }}
          placeholder={
            dialog?.mode === "create"
              ? dialog.isDir
                ? "文件夹名称，如 figures"
                : "文件名，可含路径，如 sections/intro.tex"
              : ""
          }
        />
      </Dialog>
    </div>
  );
}

export const FileTreePanel = memo(FileTreePanelComp);
