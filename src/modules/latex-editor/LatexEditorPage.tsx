import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Eye,
  FileDiff,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  FileText,
  Play,
  RotateCcw,
  Save,
} from 'lucide-react';
import { Badge, Button, EmptyState, Page, Panel, Tooltip, cn, confirm, toast } from '@renderer/ui';
import { useExternalChangeStore } from '@renderer/stores/externalChangeStore';
import { useParams } from 'react-router-dom';
import { useLatexEngineStore } from '@renderer/stores/latexEngineStore';
import { FileViewer } from './FileViewer';
import type { FileViewerHandle, FileKind } from './FileViewer';
import { getFileKind } from './FileViewer';
import { VersionDropdown } from './VersionDropdown';
import { PreviewPanel } from './PreviewPanel';
import type { CompilePhase } from './PreviewPanel';
import { SaveVersionModal } from './SaveVersionModal';
import { VersionDiffModal } from './VersionDiffModal';
import { FileTreePanel } from './FileTreePanel';
import { useLatexEditorStore } from './store';
import { TRANSITIONS } from '@renderer/lib/motion';
import type { LatexFileNode, LatexEngineType } from '@shared/types';

function LatexEditorPageComp(): React.ReactElement | null {
  const { id } = useParams<{ id: string }>();

  const editorRef = useRef<FileViewerHandle>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);

  const versions = useLatexEditorStore((s) => s.versions);
  const selectedVersionId = useLatexEditorStore((s) => s.selectedVersionId);
  const editorContent = useLatexEditorStore((s) => s.editorContent);
  const loading = useLatexEditorStore((s) => s.loading);
  const saving = useLatexEditorStore((s) => s.saving);
  const error = useLatexEditorStore((s) => s.error);

  const loadVersions = useLatexEditorStore((s) => s.loadVersions);
  const selectVersion = useLatexEditorStore((s) => s.selectVersion);
  const setEditorContent = useLatexEditorStore((s) => s.setEditorContent);

  const projectId = id ?? '';

  // ---- File management state ----
  const [files, setFiles] = useState<LatexFileNode[]>([]);
  const [mainFile, setMainFile] = useState<string | null>(null);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [activeFileKind, setActiveFileKind] = useState<FileKind>('text');
  const [binaryContent, setBinaryContent] = useState<string | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileDirty, setFileDirty] = useState(false);
  const [importing, setImporting] = useState(false);
  const [fileTreeCollapsed, setFileTreeCollapsed] = useState(() => window.innerWidth < 1280);
  /** The active file as last read from or written to disk; tells us when something else changed it. */
  const diskRef = useRef<string | null>(null);
  const warnedRef = useRef<string | null>(null);

  // When the panes get narrow, pushing the editor aside for the file tree
  // would leave only a sliver of it. Below this width the tree floats over
  // the editor instead and gets out of the way once a file is picked.
  const [treeOverlay, setTreeOverlay] = useState(false);
  const panesObserver = useRef<ResizeObserver | null>(null);
  const panesRef = useCallback((el: HTMLDivElement | null) => {
    panesObserver.current?.disconnect();
    panesObserver.current = null;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setTreeOverlay(entry.contentRect.width < TREE_OVERLAY_BELOW));
    ro.observe(el);
    panesObserver.current = ro;
  }, []);

  // ---- LaTeX engine state (global — persists across page navigations) ----
  const engineStatus = useLatexEngineStore((s) => s.engineStatus);
  const engineInstalling = useLatexEngineStore((s) => s.engineInstalling);
  const engineProgress = useLatexEngineStore((s) => s.engineProgress);
  const engineError = useLatexEngineStore((s) => s.engineError);
  const installEngine = useLatexEngineStore((s) => s.installEngine);

  // Selected engine type — loaded from config; 'tectonic' by default.
  // System engines (pdflatex/xelatex/lualatex) don't require Tectonic to be installed.
  const [engineType, setEngineType] = useState<LatexEngineType>('tectonic');
  useEffect(() => {
    void window.api.latex
      .getEngineConfig()
      .then(setEngineType)
      .catch(() => {
        // best-effort — default to 'tectonic'
      });
  }, []);

  // ---- Compile state (local — per-page, not persisted) ----
  const [compilePhase, setCompilePhase] = useState<CompilePhase>('idle');
  const [compileLog, setCompileLog] = useState('');
  const [compileErrors, setCompileErrors] = useState<string[]>([]);
  const [pdfBase64, setPdfBase64] = useState<string | null>(null);
  const [errorAnalysis, setErrorAnalysis] = useState('');
  const [analyzingError, setAnalyzingError] = useState(false);

  // Subscribe to compile log stream while compiling.
  useEffect(() => {
    if (compilePhase !== 'compiling') return;
    const unsubscribe = window.api.latex.onCompileLog((entry) => {
      setCompileLog((prev) => prev + entry.text);
    });
    return unsubscribe;
  }, [compilePhase]);

  useEffect(() => {
    if (!projectId) return;
    void loadVersions(projectId);
  }, [projectId, loadVersions]);

  // ---- Load file content (text or binary) ----
  const loadFileContent = useCallback(
    async (filePath: string): Promise<void> => {
      if (!projectId) return;
      const kind = getFileKind(filePath);
      setActiveFileKind(kind);
      setFileLoading(true);
      setBinaryContent(null);
      // Clear text content immediately for non-text files to avoid stale display
      if (kind !== 'text') {
        setEditorContent('');
      }
      try {
        if (kind === 'text') {
          const content = await window.api.latex.readFile(projectId, filePath);
          diskRef.current = content;
          setEditorContent(content);
        } else {
          // PDF, image, or other binary file
          const base64 = await window.api.latex.readBinaryFile(projectId, filePath);
          setBinaryContent(base64);
        }
        setFileDirty(false);
      } catch (e) {
        toast.error({
          title: '打开文件失败',
          description: (e as Error).message,
        });
      } finally {
        setFileLoading(false);
      }
    },
    [projectId, setEditorContent],
  );

  // ---- File tree loading ----
  const refreshFiles = useCallback(async () => {
    if (!projectId) return;
    try {
      const result = await window.api.latex.listFiles(projectId);
      setFiles(result.files);
      setMainFile(result.mainFile);
      // Auto-select main file (or first .tex file) if nothing active
      if (!activeFile && result.mainFile) {
        setActiveFile(result.mainFile);
        await loadFileContent(result.mainFile);
      } else if (!activeFile && result.files.length > 0) {
        const firstTex = findFirstTexFile(result.files);
        if (firstTex) {
          setActiveFile(firstTex);
          await loadFileContent(firstTex);
        }
      }
    } catch {
      // File management is best-effort in browser dev mode
    }
  }, [projectId, activeFile, loadFileContent]);

  useEffect(() => {
    void refreshFiles();
  }, [refreshFiles]);

  /**
   * Save the open file. If something else (an agent, another editor) changed
   * it on disk since we loaded it, ask before overwriting; without asking
   * (auto-save), skip the save. Returns whether the file was written.
   */
  const writeActive = useCallback(
    async (interactive: boolean): Promise<boolean> => {
      if (!projectId || !activeFile) return false;
      let disk: string | null = null;
      try {
        disk = await window.api.latex.readFile(projectId, activeFile);
      } catch {
        disk = null;
      }
      if (diskRef.current !== null && disk !== null && disk !== diskRef.current && disk !== editorContent) {
        if (!interactive) {
          toast.warning({ title: '没有自动保存', description: `${activeFile} 已在外部被修改，请手动保存` });
          return false;
        }
        const ok = await confirm({
          title: `${activeFile} 已在外部被修改`,
          description: '可能是 agent 改的。覆盖会丢掉那些改动。',
          confirmText: '覆盖',
          danger: true,
        });
        if (!ok) return false;
      }
      await window.api.latex.writeFile(projectId, activeFile, editorContent);
      diskRef.current = editorContent;
      setFileDirty(false);
      return true;
    },
    [projectId, activeFile, editorContent],
  );

  /** Pick up changes made outside the editor: reload a clean file, warn about a dirty one. */
  const syncFromDisk = useCallback(async () => {
    if (!projectId) return;
    try {
      const result = await window.api.latex.listFiles(projectId);
      setFiles(result.files);
      setMainFile(result.mainFile);
    } catch {
      return;
    }
    if (!activeFile || activeFileKind !== 'text') return;
    let disk: string;
    try {
      disk = await window.api.latex.readFile(projectId, activeFile);
    } catch {
      return;
    }
    if (disk === diskRef.current) return;
    if (!fileDirty) {
      diskRef.current = disk;
      setEditorContent(disk);
      toast.info({ title: `${activeFile} 已更新`, description: '文件在外部被修改，已重新载入' });
    } else if (warnedRef.current !== disk) {
      warnedRef.current = disk;
      toast.warning({ title: `${activeFile} 已在外部被修改`, description: '你有未保存的改动，保存时会再确认' });
    }
  }, [projectId, activeFile, activeFileKind, fileDirty, setEditorContent]);

  const revision = useExternalChangeStore((s) => s.revision);
  useEffect(() => {
    if (revision === 0) return;
    void syncFromDisk();
    if (projectId) void loadVersions(projectId);
    // Only on a new revision, not whenever syncFromDisk is recreated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);
  useEffect(() => {
    const onFocus = (): void => void syncFromDisk();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [syncFromDisk]);

  // ---- File operations ----
  const handleFileSelect = useCallback(
    async (filePath: string) => {
      if (!projectId) return;
      if (treeOverlay) setFileTreeCollapsed(true);
      // Auto-save previous file if dirty (only for text files)
      if (fileDirty && activeFile && activeFileKind === 'text') {
        try {
          if (!(await writeActive(true))) return;
        } catch (e) {
          toast.error({
            title: '自动保存失败',
            description: (e as Error).message,
          });
        }
      }
      setActiveFile(filePath);
      await loadFileContent(filePath);
    },
    [projectId, treeOverlay, fileDirty, activeFile, activeFileKind, writeActive, loadFileContent],
  );

  const handleImportZip = useCallback(
    async (zipPath: string) => {
      if (!projectId) return;
      setImporting(true);
      try {
        const result = await window.api.latex.importZip(projectId, zipPath);
        setFiles(result.files);
        setMainFile(result.mainFile);
        // Load main file into editor
        if (result.mainFile) {
          setActiveFile(result.mainFile);
          await loadFileContent(result.mainFile);
        }
        toast.success({
          title: '模板导入成功',
          description: result.mainFile ? `主文件: ${result.mainFile}` : '未找到 .tex 文件',
        });
      } catch (e) {
        toast.error({ title: '导入失败', description: (e as Error).message });
      } finally {
        setImporting(false);
      }
    },
    [projectId, loadFileContent],
  );

  const handleSaveFile = useCallback(async () => {
    if (!projectId || !activeFile) {
      toast.info({
        title: '没有可保存的文件',
        description: '请先选择或导入一个文件',
      });
      return;
    }
    if (activeFileKind !== 'text') {
      toast.info({ title: '无法保存', description: '仅支持编辑文本文件' });
      return;
    }
    try {
      if (!(await writeActive(true))) return;
      toast.success({ title: '已保存', description: activeFile });
    } catch (e) {
      toast.error({ title: '保存失败', description: (e as Error).message });
    }
  }, [projectId, activeFile, activeFileKind, editorContent]);

  // Track editor content changes for dirty state
  const handleEditorChange = (value: string): void => {
    setEditorContent(value);
    // A reload from disk also comes through here; it is not an edit.
    setFileDirty(value !== diskRef.current);
  };

  // Ctrl+S / Cmd+S to save file
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        void handleSaveFile();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleSaveFile]);

  // Ask LLM to analyze a failed compile log and surface the likely root cause.
  const analyzeCompileError = useCallback(async (log: string) => {
    if (!log.trim()) return;
    setAnalyzingError(true);
    setErrorAnalysis('');
    try {
      const analysis = await window.api.llm.summarize('latex_error', log);
      if (analysis.trim()) {
        setErrorAnalysis(analysis.trim());
      }
    } catch {
      // LLM analysis is best-effort — silently skip on failure
    } finally {
      setAnalyzingError(false);
    }
  }, []);

  const runCompile = useCallback(async () => {
    if (!projectId) return;

    // Auto-save before compile if there's an active text file
    if (fileDirty && activeFile && activeFileKind === 'text') {
      try {
        if (!(await writeActive(true))) return;
      } catch (e) {
        toast.error({
          title: '编译前自动保存失败',
          description: (e as Error).message,
        });
        return;
      }
    }

    // Reset compile state for a fresh run.
    setCompilePhase('compiling');
    setCompileLog('');
    setCompileErrors([]);
    setPdfBase64(null);
    setErrorAnalysis('');
    setAnalyzingError(false);
    try {
      // Prefer project-based compilation when files exist on disk
      let result;
      const projectHasFiles = files.length > 0 || mainFile !== null;
      if (projectHasFiles && mainFile) {
        result = await window.api.latex.compileProject(projectId, mainFile);
      } else {
        if (!editorContent.trim()) {
          toast.warning({
            title: '编辑器内容为空',
            description: '请先导入 LaTeX 模板或输入内容',
          });
          setCompilePhase('idle');
          return;
        }
        result = await window.api.latex.compile(editorContent);
      }
      // Always sync the final log from the result (covers any tail missed by stream).
      setCompileLog(result.log);
      if (result.success && result.pdfBase64) {
        setPdfBase64(result.pdfBase64);
        setCompileErrors([]);
        setCompilePhase('success');
        toast.success({ title: '编译成功' });
      } else {
        setCompileErrors(result.errors);
        setCompilePhase('error');
        if (result.errors.length === 0) {
          toast.error({ title: '编译失败', description: '请查看日志了解详情' });
        } else {
          toast.error({ title: '编译失败', description: result.errors[0] });
        }
        // Ask LLM to analyze the failure reason
        void analyzeCompileError(result.log);
      }
    } catch (e) {
      const msg = (e as Error).message;
      setCompileErrors([msg]);
      setCompilePhase('error');
      toast.error({ title: '编译失败', description: msg });
      // Analyze the exception message as well
      void analyzeCompileError(msg);
    }
  }, [projectId, fileDirty, activeFile, activeFileKind, writeActive, files, mainFile, analyzeCompileError]);

  const handleCompile = (): void => {
    // Only block compilation when using Tectonic and it's not installed.
    // System engines (pdflatex/xelatex/lualatex) are validated in the main process.
    if (engineType === 'tectonic' && engineStatus?.installed !== true) {
      toast.info({ title: '请先安装 LaTeX 引擎' });
      return;
    }
    void runCompile();
  };

  const handleInstallEngine = useCallback(async () => {
    try {
      await installEngine();
      const status = useLatexEngineStore.getState().engineStatus;
      toast.success({
        title: 'Tectonic 引擎安装完成',
        description: `版本 ${status?.version ?? ''}`,
      });
    } catch (e) {
      toast.error({ title: '引擎安装失败', description: (e as Error).message });
    }
  }, [installEngine]);

  const handleSaveVersion = async (): Promise<void> => {
    if (!projectId) {
      toast.error({ title: '缺少项目 ID，无法保存' });
      return;
    }
    // Flush unsaved edits first — the version snapshots files from disk.
    if (fileDirty && activeFile && activeFileKind === 'text') {
      try {
        if (!(await writeActive(true))) return;
      } catch (e) {
        toast.error({ title: '保存失败', description: (e as Error).message });
        return;
      }
    }
    setSaveModalOpen(true);
  };

  const handleVersionChange = (versionId: string): void => {
    selectVersion(versionId);
  };

  // Reload the file tree and the open file after a version was restored to disk.
  const handleVersionRestored = useCallback(async () => {
    if (!projectId) return;
    setFileDirty(false);
    try {
      const result = await window.api.latex.listFiles(projectId);
      setFiles(result.files);
      setMainFile(result.mainFile);
      const stillExists = activeFile ? flattenFilePaths(result.files).includes(activeFile) : false;
      const next = stillExists ? activeFile : (result.mainFile ?? findFirstTexFile(result.files));
      setActiveFile(next ?? null);
      if (next) {
        await loadFileContent(next);
      } else {
        setEditorContent('');
      }
    } catch (e) {
      toast.error({ title: '刷新文件失败', description: (e as Error).message });
    }
  }, [projectId, activeFile, loadFileContent, setEditorContent]);

  const handleRetry = (): void => {
    if (projectId) void loadVersions(projectId);
  };

  if (!projectId) {
    return <EmptyState size="page" title="参数错误" description="未提供项目 ID" />;
  }

  if (loading && versions.length === 0) {
    return null;
  }

  const activeFileName = activeFile ? activeFile.split('/').pop() : null;
  const activeDir = activeFile && activeFile.includes('/') ? activeFile.slice(0, activeFile.lastIndexOf('/') + 1) : '';
  const selectedVersion = versions.find((v) => v.id === selectedVersionId) ?? null;

  const leading = (
    <>
      <Tooltip content={fileTreeCollapsed ? '显示文件' : '隐藏文件'}>
        <Button
          size="sm"
          variant="ghost"
          aria-label={fileTreeCollapsed ? '显示文件' : '隐藏文件'}
          icon={fileTreeCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          onClick={() => setFileTreeCollapsed((v) => !v)}
        />
      </Tooltip>
      {activeFile ? (
        <span className="flex min-w-0 items-center gap-1.5 text-body" title={activeFile}>
          {activeDir && <span className="truncate text-fg-subtle">{activeDir}</span>}
          <span className="shrink-0 font-medium text-fg-strong">{activeFileName}</span>
          {activeFileKind !== 'text' && <Badge>只读</Badge>}
          {fileDirty && activeFileKind === 'text' && (
            <span className="size-1.5 shrink-0 rounded-full bg-accent" title="有未保存的修改" aria-label="未保存" />
          )}
        </span>
      ) : (
        <span className="truncate text-body text-fg-subtle">未打开文件</span>
      )}
    </>
  );

  const compileBusy = compilePhase === 'compiling' || engineInstalling || importing;

  return (
    <Page
      layout="fill"
      width="full"
      title="写作"
      bodyClassName="flex-col"
      actions={
        <>
          <VersionDropdown
            versions={versions}
            selectedId={selectedVersionId}
            loading={loading}
            onChange={handleVersionChange}
          />
          <Tooltip content="与当前文件对比或恢复">
            <Button icon={<FileDiff />} disabled={!selectedVersion} onClick={() => setDiffModalOpen(true)}>
              对比 / 恢复
            </Button>
          </Tooltip>
          <Tooltip content="保存整个工程的快照">
            <Button icon={<History />} loading={saving} onClick={() => void handleSaveVersion()}>
              记录版本
            </Button>
          </Tooltip>
        </>
      }
    >
      {error && (
        <div className="flex shrink-0 items-center gap-2 rounded-md bg-warning-soft px-3 py-1.5 text-body text-warning ring-1 ring-warning/25">
          <AlertTriangle className="size-3.5" />
          <span className="flex-1">{error}</span>
          <Button size="sm" icon={<RotateCcw />} onClick={handleRetry}>
            重试
          </Button>
        </div>
      )}

      <div ref={panesRef} className="flex min-h-0 flex-1 gap-4">
        <Panel
          flush
          scroll
          className="min-w-[300px] flex-[1.4]"
          title={<span className="flex min-w-0 items-center gap-1.5">{leading}</span>}
          extra={
            <Tooltip content="保存文件" shortcut={IS_MAC ? '⌘S' : 'Ctrl+S'}>
              <Button
                size="sm"
                variant="ghost"
                icon={<Save />}
                loading={saving}
                disabled={!activeFile || activeFileKind !== 'text'}
                onClick={() => void handleSaveFile()}
              >
                保存
              </Button>
            </Tooltip>
          }
          bodyClassName="relative flex overflow-hidden"
        >
          <motion.aside
            initial={false}
            animate={{ width: fileTreeCollapsed ? 0 : 208 }}
            transition={TRANSITIONS.move}
            className={cn(
              'shrink-0 overflow-hidden',
              !fileTreeCollapsed && 'border-r border-hairline',
              treeOverlay && 'absolute inset-y-0 left-0 z-10 bg-surface shadow-md',
            )}
          >
            <div className="h-full w-[208px]">
              <FileTreePanel
                projectId={projectId}
                files={files}
                activeFile={activeFile}
                onFileSelect={(p) => void handleFileSelect(p)}
                onRefresh={() => void refreshFiles()}
                onImportZip={handleImportZip}
              />
            </div>
          </motion.aside>

          <section
            className="min-w-0 flex-1"
            onPointerDown={treeOverlay && !fileTreeCollapsed ? () => setFileTreeCollapsed(true) : undefined}
          >
            {activeFile || fileLoading ? (
              <FileViewer
                ref={editorRef}
                filePath={activeFile}
                fileKind={activeFileKind}
                textContent={editorContent}
                binaryContent={binaryContent}
                loading={fileLoading}
                onChange={handleEditorChange}
              />
            ) : (
              <EmptyState
                size="page"
                className="h-full"
                icon={<FileText />}
                title="未打开文件"
                description="从左侧选择文件，或导入模板压缩包。"
              />
            )}
          </section>
        </Panel>

        <Panel
          flush
          scroll
          className="min-w-[240px] flex-1"
          title="预览"
          icon={<Eye />}
          extra={
            <Button size="sm" variant="primary" icon={<Play />} loading={compileBusy} onClick={handleCompile}>
              编译
            </Button>
          }
          bodyClassName="overflow-hidden"
        >
          <PreviewPanel
            engineStatus={engineStatus}
            engineType={engineType}
            engineInstalling={engineInstalling}
            engineProgress={engineProgress}
            engineError={engineError}
            compilePhase={compilePhase}
            compileLog={compileLog}
            compileErrors={compileErrors}
            pdfBase64={pdfBase64}
            errorAnalysis={errorAnalysis}
            analyzingError={analyzingError}
            onInstallEngine={() => void handleInstallEngine()}
            onRetryCompile={() => void runCompile()}
          />
        </Panel>
      </div>

      <SaveVersionModal projectId={projectId} open={saveModalOpen} onClose={() => setSaveModalOpen(false)} />
      <VersionDiffModal
        projectId={projectId}
        version={selectedVersion}
        open={diffModalOpen}
        onClose={() => setDiffModalOpen(false)}
        onRestored={() => void handleVersionRestored()}
      />
    </Page>
  );
}

/** Pane-row width (px) below which the file tree floats over the editor. */
const TREE_OVERLAY_BELOW = 960;

const IS_MAC = navigator.platform.toLowerCase().includes('mac');

// Helper: find the first .tex file in the tree (depth-first)
function findFirstTexFile(nodes: LatexFileNode[]): string | null {
  for (const node of nodes) {
    if (node.type === 'file' && node.name.toLowerCase().endsWith('.tex')) {
      return node.path;
    }
    if (node.type === 'directory' && node.children) {
      const found = findFirstTexFile(node.children);
      if (found) return found;
    }
  }
  return null;
}

// Helper: collect every file path in the tree (depth-first)
function flattenFilePaths(nodes: LatexFileNode[]): string[] {
  const paths: string[] = [];
  for (const node of nodes) {
    if (node.type === 'directory') {
      if (node.children) paths.push(...flattenFilePaths(node.children));
    } else {
      paths.push(node.path);
    }
  }
  return paths;
}

export const LatexEditorPage = memo(LatexEditorPageComp);
