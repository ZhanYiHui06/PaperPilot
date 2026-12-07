import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Columns2,
  Eye,
  FileImage,
  FilePlus,
  FolderOpen,
  Import,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
} from 'lucide-react';
import { FileTree, type FileTreeOps } from '@renderer/components/shared/FileTree';
import { LatexCodeMirror, type LatexCodeMirrorHandle } from '@renderer/modules/latex-editor/LatexCodeMirror';
import { TRANSITIONS } from '@renderer/lib/motion';
import { Button, EmptyState, Page, Panel, Segmented, Spinner, Tooltip, cn, toast } from '@renderer/ui';
import type { LatexFileNode } from '@shared/types';
import { NotePreview, readFileAsBase64 } from './NotePreview';
import { IMAGE_RE, NOTE_RE, flattenFiles, mimeOf, relativeFromNote, uniquePath } from './paths';

type ViewMode = 'edit' | 'split' | 'preview';
type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

const AUTOSAVE_MS = 600;

// Notes for the ideation phase: plain Markdown files in the project's notes
// folder. Same frame as the writing tab — a file tree and editor on the left,
// a live preview on the right — but notes save themselves as you type.
function NotesPageComp(): React.ReactElement | null {
  const { id: projectId = '' } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const [files, setFiles] = useState<LatexFileNode[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [imageData, setImageData] = useState<string | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [view, setView] = useState<ViewMode>(() => (window.innerWidth < 1280 ? 'edit' : 'split'));
  const [treeOpen, setTreeOpen] = useState(() => window.innerWidth >= 1180);

  // The open note and its unsaved text, readable from async callbacks.
  const pending = useRef<{ path: string; text: string } | null>(null);
  const timer = useRef<number | null>(null);
  const editorRef = useRef<LatexCodeMirrorHandle | null>(null);

  const flat = useMemo(() => flattenFiles(files), [files]);
  const isImage = active ? IMAGE_RE.test(active) : false;

  const refresh = useCallback(async (): Promise<LatexFileNode[]> => {
    const next = await window.api.notes.list(projectId);
    setFiles(next);
    setLoaded(true);
    return next;
  }, [projectId]);

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setSaveState('saving');
    try {
      await window.api.notes.write(projectId, p.path, p.text);
      setSaveState((s) => (s === 'saving' ? 'saved' : s));
    } catch (e) {
      pending.current = pending.current ?? p;
      setSaveState('error');
      toast.error({ title: '笔记保存失败', description: (e as Error).message });
    }
  }, [projectId]);

  const open = useCallback(
    async (path: string | null): Promise<void> => {
      await flush();
      setActive(path);
      setImageData(null);
      setSaveState('saved');
      if (!path) return;
      setFileLoading(true);
      try {
        if (IMAGE_RE.test(path)) setImageData(await window.api.notes.readBinary(projectId, path));
        else setContent(await window.api.notes.read(projectId, path));
      } catch (e) {
        toast.error({ title: '打开失败', description: (e as Error).message });
        setActive(null);
      } finally {
        setFileLoading(false);
      }
    },
    [flush, projectId],
  );

  // Load the tree and open the requested note (?open=, from the overview),
  // else the most recently edited one.
  useEffect(() => {
    let cancelled = false;
    const requested = searchParams.get('open');
    if (requested) setSearchParams({}, { replace: true });
    void refresh().then((tree) => {
      if (cancelled) return;
      const notes = flattenFiles(tree).filter((f) => NOTE_RE.test(f.path));
      const target =
        notes.find((f) => f.path === requested) ??
        notes.sort((a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? ''))[0];
      if (target) void open(target.path);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Save on the way out (tab switch, window close).
  useEffect(() => {
    const onUnload = (): void => void flush();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      void flush();
    };
  }, [flush]);

  const flatRef = useRef(flat);
  flatRef.current = flat;
  const openLinked = useCallback(
    (p: string) => {
      if (flatRef.current.some((f) => f.path === p)) void open(p);
      else toast.warning({ title: '找不到这篇笔记', description: p });
    },
    [open],
  );

  const handleChange = (text: string): void => {
    if (!active || isImage) return;
    setContent(text);
    pending.current = { path: active, text };
    setSaveState('dirty');
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), AUTOSAVE_MS);
  };

  const createNote = async (): Promise<void> => {
    try {
      const taken = new Set(flat.map((f) => f.path));
      const path = await window.api.notes.create(projectId, uniquePath(taken, '未命名笔记.md'), false);
      await refresh();
      await open(path);
    } catch (e) {
      toast.error({ title: '创建失败', description: (e as Error).message });
    }
  };

  // Paste / drop images into a note: store under assets/, insert a link.
  const insertImages = async (images: File[]): Promise<void> => {
    if (!active || isImage) return;
    const lines: string[] = [];
    for (const file of images) {
      try {
        const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
        const name = file.name && file.name !== 'image.png' ? file.name : `截图-${stamp}.png`;
        const saved = await window.api.notes.saveImage(projectId, name, await readFileAsBase64(file));
        lines.push(`![${name.replace(/\.[^.]+$/, '')}](${relativeFromNote(active, saved)})`);
      } catch (e) {
        toast.error({ title: '图片保存失败', description: (e as Error).message });
      }
    }
    if (!lines.length) return;
    const insert = `${lines.join('\n')}\n`;
    editorRef.current?.insertAtCursor(insert);
    void refresh();
  };

  // Files dropped onto the tree: notes are copied in, images go to assets/.
  const importDropped = async (dropped: File[]): Promise<void> => {
    const taken = new Set(flat.map((f) => f.path));
    let firstNote: string | null = null;
    let count = 0;
    for (const file of dropped) {
      try {
        if (NOTE_RE.test(file.name)) {
          const path = uniquePath(taken, file.name);
          taken.add(path);
          await window.api.notes.write(projectId, path, await file.text());
          firstNote = firstNote ?? path;
          count++;
        } else if (IMAGE_RE.test(file.name)) {
          await window.api.notes.saveImage(projectId, file.name, await readFileAsBase64(file));
          count++;
        }
      } catch (e) {
        toast.error({ title: `导入 ${file.name} 失败`, description: (e as Error).message });
      }
    }
    if (count === 0) {
      toast.warning({ title: '没有可导入的文件', description: '支持 .md、.markdown、.txt 和常见图片格式。' });
      return;
    }
    await refresh();
    toast.success({ title: `已导入 ${count} 个文件` });
    if (firstNote) await open(firstNote);
  };

  const importFromDisk = async (): Promise<void> => {
    try {
      const paths = await window.api.notes.importDialog(projectId);
      if (!paths.length) return;
      await refresh();
      toast.success({ title: `已导入 ${paths.length} 个文件` });
      const note = paths.find((p) => NOTE_RE.test(p));
      if (note) await open(note);
    } catch (e) {
      toast.error({ title: '导入失败', description: (e as Error).message });
    }
  };

  const openFolder = (): void => {
    window.api.notes
      .openFolder(projectId)
      .catch((e: Error) => toast.error({ title: '无法打开文件夹', description: e.message }));
  };

  const ops = useMemo<FileTreeOps>(
    () => ({
      create: (path, isDir) => window.api.notes.create(projectId, path, isDir),
      rename: async (from, to) => {
        await flush();
        await window.api.notes.rename(projectId, from, to);
      },
      remove: (path) => window.api.notes.delete(projectId, path),
    }),
    [projectId, flush],
  );

  const within = (path: string, root: string): boolean => path === root || path.startsWith(`${root}/`);

  const saveLabel: Record<SaveState, string> = {
    saved: '已保存',
    dirty: '未保存',
    saving: '保存中…',
    error: '保存失败',
  };
  const activeName = active?.split('/').pop() ?? '';
  const activeDir = active && active.includes('/') ? active.slice(0, active.lastIndexOf('/') + 1) : '';
  const showEditor = !isImage && view !== 'preview';
  const showPreviewInline = !isImage && view === 'preview';
  const showPreviewPanel = !isImage && view === 'split';

  const title = (
    <span className="flex min-w-0 items-center gap-1.5">
      <Tooltip content={treeOpen ? '隐藏文件' : '显示文件'}>
        <Button
          size="sm"
          variant="ghost"
          aria-label={treeOpen ? '隐藏文件' : '显示文件'}
          icon={treeOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
          onClick={() => setTreeOpen((v) => !v)}
        />
      </Tooltip>
      {active ? (
        <span className="flex min-w-0 items-center gap-1.5 text-body" title={active}>
          {activeDir && <span className="truncate text-fg-subtle">{activeDir}</span>}
          <span className="shrink-0 font-medium text-fg-strong">{activeName}</span>
        </span>
      ) : (
        <span className="text-body text-fg-subtle">未打开笔记</span>
      )}
    </span>
  );

  const status =
    active && !isImage ? (
      <span
        className={cn(
          'flex items-center gap-1.5 pr-1 text-caption',
          saveState === 'error' ? 'text-danger' : 'text-fg-subtle',
        )}
        aria-live="polite"
      >
        {saveState === 'saving' ? (
          <Spinner className="size-3" />
        ) : (
          <span
            className={cn(
              'size-1.5 rounded-full',
              saveState === 'saved' && 'bg-success',
              saveState === 'dirty' && 'bg-accent',
              saveState === 'error' && 'bg-danger',
            )}
          />
        )}
        {saveLabel[saveState]}
      </span>
    ) : null;

  const preview = active && !isImage && (
    <NotePreview projectId={projectId} notePath={active} content={content} onOpenNote={openLinked} />
  );

  const empty = loaded && flat.length === 0;

  return (
    <Page
      layout="fill"
      width="full"
      title="笔记"
      description="选题阶段的想法、文献摘录和讨论记录，以 Markdown 文件保存在本地。"
      actions={
        <>
          <Segmented<ViewMode>
            aria-label="视图"
            value={view}
            onChange={setView}
            options={[
              { value: 'edit', label: '编辑', icon: <PenLine /> },
              { value: 'split', label: '分栏', icon: <Columns2 /> },
              { value: 'preview', label: '预览', icon: <Eye /> },
            ]}
          />
          <Tooltip content="选择 .md 或图片文件导入">
            <Button icon={<Import />} onClick={() => void importFromDisk()}>
              导入
            </Button>
          </Tooltip>
          <Tooltip content="在系统文件管理器中打开笔记文件夹">
            <Button icon={<FolderOpen />} aria-label="打开笔记文件夹" onClick={openFolder} />
          </Tooltip>
        </>
      }
    >
      <Panel
        flush
        scroll
        className={showPreviewPanel ? 'flex-[1.2]' : 'flex-1'}
        title={title}
        extra={status}
        bodyClassName="flex overflow-hidden"
      >
        <motion.aside
          initial={false}
          animate={{ width: treeOpen ? 208 : 0 }}
          transition={TRANSITIONS.move}
          className={cn('shrink-0 overflow-hidden', treeOpen && 'border-r border-hairline')}
        >
          <div className="h-full w-[208px]">
            <FileTree
              files={files}
              activeFile={active}
              onFileSelect={(p) => void open(p)}
              onRefresh={() => void refresh()}
              ops={ops}
              fileNoun="笔记"
              placeholders={{ file: '笔记名称，可含文件夹，如 文献/综述', folder: '文件夹名称，如 文献' }}
              onCreated={(p) => void open(p)}
              onRenamed={(from, to) => {
                if (active && within(active, from)) void open(to + active.slice(from.length));
              }}
              onRemoved={(p) => {
                if (active && within(active, p)) {
                  pending.current = null;
                  void open(null);
                }
              }}
              onDropFiles={(dropped) => void importDropped(dropped)}
              emptyHint={{
                icon: <FilePlus />,
                text: (
                  <>
                    新建第一篇笔记
                    <br />
                    或把 .md 文件拖到这里
                  </>
                ),
                onClick: () => void createNote(),
              }}
            />
          </div>
        </motion.aside>

        <section className="relative min-w-0 flex-1">
          {fileLoading ? (
            <div className="flex h-full items-center justify-center">
              <Spinner />
            </div>
          ) : !active ? (
            <EmptyState
              size="page"
              className="h-full"
              icon={<NotebookPen />}
              title={empty ? '还没有笔记' : '选择一篇笔记'}
              description={
                empty
                  ? '记下选题想法、读过的文献和组会讨论。每篇笔记都是一个 .md 文件，可以用其他编辑器打开。'
                  : '从左侧文件列表中选择，或新建一篇。'
              }
              action={
                <>
                  <Button variant="primary" icon={<FilePlus />} onClick={() => void createNote()}>
                    新建笔记
                  </Button>
                  {empty && (
                    <Button icon={<Import />} onClick={() => void importFromDisk()}>
                      导入 .md
                    </Button>
                  )}
                </>
              }
            />
          ) : isImage ? (
            <div className="flex h-full items-center justify-center overflow-auto bg-recessed p-6">
              {imageData ? (
                <img
                  src={`data:${mimeOf(active)};base64,${imageData}`}
                  alt={activeName}
                  className="max-h-full max-w-full rounded-xs object-contain shadow-md"
                />
              ) : (
                <FileImage className="size-6 text-fg-subtle" />
              )}
            </div>
          ) : showEditor ? (
            <LatexCodeMirror
              key={active}
              ref={editorRef}
              mode="markdown"
              value={content}
              onChange={handleChange}
              onImageFiles={(imgs) => void insertImages(imgs)}
              onSave={() => void flush()}
            />
          ) : showPreviewInline ? (
            <div className="h-full overflow-y-auto">{preview}</div>
          ) : null}
        </section>
      </Panel>

      {showPreviewPanel && active && (
        <Panel flush scroll className="flex-1" title="预览" icon={<Eye />}>
          {preview}
        </Panel>
      )}
    </Page>
  );
}

export const NotesPage = memo(NotesPageComp);
