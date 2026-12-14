import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC_CHANNELS } from '../shared/types';
import type {
  AgentConfig,
  ChangeLogEntry,
  ExternalChange,
  RemoteConflict,
  RemoteServer,
  RemoteServerInput,
  RemoteServerList,
  RemoteSyncResult,
} from '../shared/types';
import type { McpLaunch } from '../shared/mcpClientConfig';
import type {
  Project,
  CreateProjectInput,
  ProgressNode,
  CreateProgressNodeInput,
  ProgressFlowResult,
  ProjectPhase,
  CodeVersion,
  Experiment,
  LatexVersion,
  LatexVersionFile,
  LatexVersionFileInput,
  Email,
  EmailType,
  LLMConfig,
  EmailConfig,
  GitConfig,
  AppConfig,
  GitStatus,
  GitCommit,
  EmailTestResult,
  LLMTestResult,
  LLMClassifyEmailResult,
  ParsedExperimentData,
  LatexCompileResult,
  LatexEngineStatus,
  LatexEngineProgress,
  LatexEngineInfo,
  LatexEngineType,
  LatexFileNode,
  NoteSnapshot,
} from '../shared/types';

const api = {
  db: {
    projects: {
      list: (): Promise<Project[]> => ipcRenderer.invoke(IPC_CHANNELS.DB_PROJECTS_LIST),
      get: (id: string): Promise<Project | null> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROJECTS_GET, id),
      create: (input: CreateProjectInput): Promise<Project> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROJECTS_CREATE, input),
      update: (id: string, input: Partial<Project>): Promise<Project> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROJECTS_UPDATE, id, input),
      delete: (id: string): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROJECTS_DELETE, id),
      archive: (id: string): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROJECTS_ARCHIVE, id),
      listArchived: (): Promise<Project[]> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROJECTS_LIST_ARCHIVED),
      restore: (id: string): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROJECTS_RESTORE, id),
    },
    progressNodes: {
      list: (projectId: string): Promise<ProgressNode[]> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROGRESS_NODES_LIST, projectId),
      create: (input: CreateProgressNodeInput): Promise<ProgressNode> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROGRESS_NODES_CREATE, input),
      update: (id: string, input: Partial<ProgressNode>): Promise<ProgressNode> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROGRESS_NODES_UPDATE, id, input),
      delete: (id: string): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROGRESS_NODES_DELETE, id),
      advance: (projectId: string, phase: ProjectPhase): Promise<ProgressFlowResult> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROGRESS_ADVANCE, projectId, phase),
      createBranch: (
        projectId: string,
        label: string,
        startPhase: ProjectPhase,
      ): Promise<ProgressFlowResult> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROGRESS_BRANCH, projectId, label, startPhase),
      goBack: (projectId: string): Promise<ProgressFlowResult> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROGRESS_GO_BACK, projectId),
      endFlow: (projectId: string): Promise<ProgressFlowResult> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_PROGRESS_END_FLOW, projectId),
    },
    codeVersions: {
      list: (projectId: string): Promise<CodeVersion[]> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_CODE_VERSIONS_LIST, projectId),
      create: (input: Partial<CodeVersion>): Promise<CodeVersion> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_CODE_VERSIONS_CREATE, input),
      update: (id: string, input: Partial<CodeVersion>): Promise<CodeVersion> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_CODE_VERSIONS_UPDATE, id, input),
      delete: (id: string): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_CODE_VERSIONS_DELETE, id),
    },
    experiments: {
      list: (projectId: string): Promise<Experiment[]> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EXPERIMENTS_LIST, projectId),
      create: (input: Partial<Experiment>): Promise<Experiment> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EXPERIMENTS_CREATE, input),
      update: (id: string, input: Partial<Experiment>): Promise<Experiment> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EXPERIMENTS_UPDATE, id, input),
      delete: (id: string): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EXPERIMENTS_DELETE, id),
    },
    latexVersions: {
      list: (projectId: string): Promise<LatexVersion[]> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_LATEX_VERSIONS_LIST, projectId),
      create: (
        input: Partial<LatexVersion> & { files?: LatexVersionFileInput[] },
      ): Promise<LatexVersion> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_LATEX_VERSIONS_CREATE, input),
      delete: (id: string): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_LATEX_VERSIONS_DELETE, id),
      listFiles: (versionId: string): Promise<LatexVersionFile[]> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_LATEX_VERSION_FILES_LIST, versionId),
    },
    emails: {
      list: (projectId: string): Promise<Email[]> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EMAILS_LIST, projectId),
      create: (input: Partial<Email>): Promise<Email> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EMAILS_CREATE, input),
      update: (id: string, input: Partial<Email>): Promise<Email> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EMAILS_UPDATE, id, input),
      delete: (id: string): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EMAILS_DELETE, id),
    },
    llmConfig: {
      get: (): Promise<LLMConfig | null> => ipcRenderer.invoke(IPC_CHANNELS.DB_LLM_CONFIG_GET),
      update: (config: LLMConfig): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_LLM_CONFIG_UPDATE, config),
    },
    emailConfig: {
      get: (): Promise<EmailConfig | null> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EMAIL_CONFIG_GET),
      save: (config: EmailConfig): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_EMAIL_CONFIG_SAVE, config),
      delete: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.DB_EMAIL_CONFIG_DELETE),
    },
    gitConfig: {
      get: (): Promise<GitConfig | null> => ipcRenderer.invoke(IPC_CHANNELS.DB_GIT_CONFIG_GET),
      save: (config: GitConfig): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_GIT_CONFIG_SAVE, config),
    },
    appConfig: {
      get: (): Promise<AppConfig | null> => ipcRenderer.invoke(IPC_CHANNELS.DB_APP_CONFIG_GET),
      save: (config: AppConfig): Promise<void> =>
        ipcRenderer.invoke(IPC_CHANNELS.DB_APP_CONFIG_SAVE, config),
    },
  },
  git: {
    getStatus: (repoPath: string): Promise<GitStatus> =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_GET_STATUS, repoPath),
    getDiff: (repoPath: string, from?: string, to?: string): Promise<string> =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_GET_DIFF, repoPath, from, to),
    getCommits: (repoPath: string, limit?: number): Promise<GitCommit[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_GET_COMMITS, repoPath, limit),
  },
  email: {
    connect: (config: EmailConfig): Promise<boolean> =>
      ipcRenderer.invoke(IPC_CHANNELS.EMAIL_CONNECT, config),
    fetch: (projectId: string): Promise<Email[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.EMAIL_FETCH, projectId),
    classify: (emailId: string): Promise<EmailType> =>
      ipcRenderer.invoke(IPC_CHANNELS.EMAIL_CLASSIFY, emailId),
    testConnection: (config: EmailConfig): Promise<EmailTestResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.EMAIL_TEST_CONNECTION, config),
    // Subscribe to individual emails as they are fetched (streaming).
    onEmailFetched: (cb: (email: Email) => void): (() => void) => {
      const handler = (_e: unknown, data: Email): void => cb(data);
      ipcRenderer.on('email:fetched', handler);
      return () => {
        ipcRenderer.removeListener('email:fetched', handler);
      };
    },
  },
  llm: {
    summarize: (
      type: 'code' | 'experiment' | 'latex' | 'email' | 'latex_error',
      content: string,
    ): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.LLM_SUMMARIZE, type, content),
    classifyEmail: (content: string): Promise<LLMClassifyEmailResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.LLM_CLASSIFY_EMAIL, content),
    parseExperiment: (logContent: string): Promise<ParsedExperimentData> =>
      ipcRenderer.invoke(IPC_CHANNELS.LLM_PARSE_EXPERIMENT, logContent),
    testConnection: (): Promise<LLMTestResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.LLM_TEST_CONNECTION),
  },
  dialog: {
    saveFile: (defaultName: string, filters?: Array<{ name: string; extensions: string[] }>) =>
      ipcRenderer.invoke(IPC_CHANNELS.DIALOG_SAVE_FILE, defaultName, filters),
    openDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.DIALOG_OPEN_DIRECTORY),
    writeFile: (filePath: string, content: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.DIALOG_WRITE_FILE, filePath, content),
  },
  latex: {
    getEngineStatus: (): Promise<LatexEngineStatus> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_GET_ENGINE_STATUS),
    ensureEngine: (): Promise<LatexEngineStatus> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_ENSURE_ENGINE),
    compile: (source: string): Promise<LatexCompileResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_COMPILE, source),
    compileProject: (projectId: string, mainFile: string): Promise<LatexCompileResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_COMPILE_PROJECT, projectId, mainFile),
    getEngineConfig: (): Promise<LatexEngineType> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_GET_ENGINE_CONFIG),
    setEngineConfig: (engine: LatexEngineType): Promise<LatexEngineType> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_SET_ENGINE_CONFIG, engine),
    detectSystemEngines: (): Promise<LatexEngineInfo[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_DETECT_SYSTEM_ENGINES),
    // Subscribe to engine setup progress events. Returns an unsubscribe fn.
    onEngineProgress: (cb: (p: LatexEngineProgress) => void): (() => void) => {
      const handler = (_e: unknown, data: LatexEngineProgress): void => cb(data);
      ipcRenderer.on('latex:engine-progress', handler);
      return () => {
        ipcRenderer.removeListener('latex:engine-progress', handler);
      };
    },
    // Subscribe to compile log chunks streamed during compilation.
    onCompileLog: (cb: (entry: { stream: 'stdout' | 'stderr'; text: string }) => void): (() => void) => {
      const handler = (_e: unknown, data: { stream: 'stdout' | 'stderr'; text: string }): void =>
        cb(data);
      ipcRenderer.on('latex:compile-log', handler);
      return () => {
        ipcRenderer.removeListener('latex:compile-log', handler);
      };
    },
    // --- File management ---
    getStoragePath: (): Promise<{ path: string; isCustom: boolean }> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_GET_STORAGE_PATH),
    setStoragePath: (path: string | null): Promise<{ path: string; isCustom: boolean }> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_SET_STORAGE_PATH, path),
    importZip: (projectId: string, zipPath: string): Promise<{ files: LatexFileNode[]; mainFile: string | null }> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_IMPORT_ZIP, projectId, zipPath),
    listFiles: (projectId: string): Promise<{ files: LatexFileNode[]; mainFile: string | null }> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_LIST_FILES, projectId),
    readFile: (projectId: string, filePath: string): Promise<string> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_READ_FILE, projectId, filePath),
    readBinaryFile: (projectId: string, filePath: string): Promise<string> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_READ_BINARY_FILE, projectId, filePath),
    writeFile: (projectId: string, filePath: string, content: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_WRITE_FILE, projectId, filePath, content),
    deleteFile: (projectId: string, filePath: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_DELETE_FILE, projectId, filePath),
    createFile: (projectId: string, filePath: string, isDirectory: boolean): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_CREATE_FILE, projectId, filePath, isDirectory),
    renameFile: (projectId: string, oldPath: string, newPath: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_RENAME_FILE, projectId, oldPath, newPath),
    getMainFile: (projectId: string): Promise<string | null> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_GET_MAIN_FILE, projectId),
    setMainFile: (projectId: string, filePath: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_SET_MAIN_FILE, projectId, filePath),
    // Read every project file in one call (text as UTF-8, binary as base64).
    snapshotProject: (projectId: string): Promise<LatexVersionFileInput[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_SNAPSHOT_PROJECT, projectId),
    // Write a version's snapshot back to disk.
    restoreVersion: (
      projectId: string,
      versionId: string,
    ): Promise<{ restored: number; removed: number; backupVersionId: string }> =>
      ipcRenderer.invoke(IPC_CHANNELS.LATEX_RESTORE_VERSION, projectId, versionId),
    // Get the filesystem path of a dropped File object (Electron drag-and-drop).
    getFilePath: (file: File): string => webUtils.getPathForFile(file),
  },
  notes: {
    list: (projectId: string): Promise<LatexFileNode[]> => ipcRenderer.invoke(IPC_CHANNELS.NOTES_LIST, projectId),
    read: (projectId: string, path: string): Promise<string> =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_READ, projectId, path),
    readBinary: (projectId: string, path: string): Promise<string> =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_READ_BINARY, projectId, path),
    write: (projectId: string, path: string, content: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_WRITE, projectId, path, content),
    /** Returns the created path (".md" is added to names without an extension). */
    create: (projectId: string, path: string, isDirectory: boolean): Promise<string> =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_CREATE, projectId, path, isDirectory),
    rename: (projectId: string, oldPath: string, newPath: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_RENAME, projectId, oldPath, newPath),
    delete: (projectId: string, path: string): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_DELETE, projectId, path),
    importDialog: (projectId: string): Promise<string[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_IMPORT_DIALOG, projectId),
    /** Save an image under assets/; returns its path from the notes root. */
    saveImage: (projectId: string, fileName: string, base64: string): Promise<string> =>
      ipcRenderer.invoke(IPC_CHANNELS.NOTES_SAVE_IMAGE, projectId, fileName, base64),
    snapshot: (projectId: string): Promise<NoteSnapshot[]> => ipcRenderer.invoke(IPC_CHANNELS.NOTES_SNAPSHOT, projectId),
    openFolder: (projectId: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.NOTES_OPEN_FOLDER, projectId),
  },
  mcp: {
    /** How agent clients start PaperPilot's MCP server on this machine. */
    getLaunch: (): Promise<McpLaunch> => ipcRenderer.invoke(IPC_CHANNELS.MCP_GET_LAUNCH),
    getConfig: (): Promise<AgentConfig> => ipcRenderer.invoke(IPC_CHANNELS.MCP_GET_CONFIG),
    setAllowWrites: (allow: boolean): Promise<AgentConfig> =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_SET_ALLOW_WRITES, allow),
    /** The project's change log, newest first (people and agents). */
    listActivity: (projectId: string): Promise<ChangeLogEntry[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_LIST_ACTIVITY, projectId),
    undoBatch: (batchId: string): Promise<number> => ipcRenderer.invoke(IPC_CHANNELS.MCP_UNDO_BATCH, batchId),
    undoSession: (sessionId: string): Promise<number> =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_UNDO_SESSION, sessionId),
    /** Another process (an agent) changed the database. Returns an unsubscribe function. */
    onExternalChange: (callback: (changes: ExternalChange[]) => void): (() => void) => {
      const handler = (_e: unknown, changes: ExternalChange[]): void => callback(changes);
      ipcRenderer.on(IPC_CHANNELS.DB_EXTERNAL_CHANGE, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.DB_EXTERNAL_CHANGE, handler);
      };
    },
  },
  remote: {
    list: (): Promise<RemoteServerList> => ipcRenderer.invoke(IPC_CHANNELS.REMOTE_LIST),
    save: (input: RemoteServerInput, id?: string): Promise<RemoteServer> =>
      ipcRenderer.invoke(IPC_CHANNELS.REMOTE_SAVE, input, id),
    delete: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.REMOTE_DELETE, id),
    /** Copy pp-outbox to the server over ssh, then sync once. */
    install: (id: string): Promise<{ version: string; result: RemoteSyncResult }> =>
      ipcRenderer.invoke(IPC_CHANNELS.REMOTE_INSTALL, id),
    sync: (id: string): Promise<RemoteSyncResult> => ipcRenderer.invoke(IPC_CHANNELS.REMOTE_SYNC, id),
    listConflicts: (projectId?: string): Promise<RemoteConflict[]> =>
      ipcRenderer.invoke(IPC_CHANNELS.REMOTE_LIST_CONFLICTS, projectId),
    resolveConflict: (recordId: string, choice: 'remote' | 'local'): Promise<RemoteConflict['status']> =>
      ipcRenderer.invoke(IPC_CHANNELS.REMOTE_RESOLVE_CONFLICT, recordId, choice),
    onSynced: (callback: (result: RemoteSyncResult | null) => void): (() => void) => {
      const handler = (_e: unknown, result: RemoteSyncResult | null): void => callback(result);
      ipcRenderer.on(IPC_CHANNELS.REMOTE_SYNCED, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.REMOTE_SYNCED, handler);
      };
    },
  },
  window: {
    /** 'darwin' | 'win32' | 'linux' — the title bar reserves room for native controls. */
    platform: process.platform as string,
    setTheme: (mode: 'light' | 'dark'): void => {
      ipcRenderer.send(IPC_CHANNELS.WINDOW_SET_THEME, mode);
    },
  },
};

export type PaperPilotAPI = typeof api;

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api);
  } catch (error) {
    console.error('Failed to expose API to renderer:', error);
  }
} else {
  // @ts-ignore reason: fallback for non-context-isolated mode
  window.api = api;
}
