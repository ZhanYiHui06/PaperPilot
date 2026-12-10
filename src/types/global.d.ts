// API type declarations for the renderer process
// This file declares the window.api interface that's exposed by the preload script

import type {
  AgentConfig,
  ChangeLogEntry,
  ExternalChange,
  RemoteConflict,
  RemoteServer,
  RemoteServerInput,
  RemoteServerList,
  RemoteSyncResult,
} from '@shared/types';
import type { McpLaunch } from '@shared/mcpClientConfig';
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
} from '@shared/types';

interface PaperPilotAPI {
  db: {
    projects: {
      list: () => Promise<Project[]>;
      listArchived: () => Promise<Project[]>;
      get: (id: string) => Promise<Project | null>;
      create: (input: CreateProjectInput) => Promise<Project>;
      update: (id: string, input: Partial<Project>) => Promise<Project>;
      delete: (id: string) => Promise<void>;
      archive: (id: string) => Promise<void>;
      restore: (id: string) => Promise<void>;
    };
    progressNodes: {
      list: (projectId: string) => Promise<ProgressNode[]>;
      create: (input: CreateProgressNodeInput) => Promise<ProgressNode>;
      update: (id: string, input: Partial<ProgressNode>) => Promise<ProgressNode>;
      delete: (id: string) => Promise<void>;
      advance: (projectId: string, phase: ProjectPhase) => Promise<ProgressFlowResult>;
      createBranch: (
        projectId: string,
        label: string,
        startPhase: ProjectPhase,
      ) => Promise<ProgressFlowResult>;
      goBack: (projectId: string) => Promise<ProgressFlowResult>;
      endFlow: (projectId: string) => Promise<ProgressFlowResult>;
    };
    codeVersions: {
      list: (projectId: string) => Promise<CodeVersion[]>;
      create: (input: Partial<CodeVersion>) => Promise<CodeVersion>;
      update: (id: string, input: Partial<CodeVersion>) => Promise<CodeVersion>;
      delete: (id: string) => Promise<void>;
    };
    experiments: {
      list: (projectId: string) => Promise<Experiment[]>;
      create: (input: Partial<Experiment>) => Promise<Experiment>;
      update: (id: string, input: Partial<Experiment>) => Promise<Experiment>;
      delete: (id: string) => Promise<void>;
    };
    latexVersions: {
      list: (projectId: string) => Promise<LatexVersion[]>;
      create: (
        input: Partial<LatexVersion> & { files?: LatexVersionFileInput[] },
      ) => Promise<LatexVersion>;
      delete: (id: string) => Promise<void>;
      listFiles: (versionId: string) => Promise<LatexVersionFile[]>;
    };
    emails: {
      list: (projectId: string) => Promise<Email[]>;
      create: (input: Partial<Email>) => Promise<Email>;
      update: (id: string, input: Partial<Email>) => Promise<Email>;
      delete: (id: string) => Promise<void>;
    };
    llmConfig: {
      get: () => Promise<LLMConfig | null>;
      update: (config: LLMConfig) => Promise<void>;
    };
    emailConfig: {
      get: () => Promise<EmailConfig | null>;
      save: (config: EmailConfig) => Promise<void>;
      delete: () => Promise<void>;
    };
    gitConfig: {
      get: () => Promise<GitConfig | null>;
      save: (config: GitConfig) => Promise<void>;
    };
    appConfig: {
      get: () => Promise<AppConfig | null>;
      save: (config: AppConfig) => Promise<void>;
    };
  };
  git: {
    getStatus: (repoPath: string) => Promise<GitStatus>;
    getDiff: (repoPath: string, from?: string, to?: string) => Promise<string>;
    getCommits: (repoPath: string, limit?: number) => Promise<GitCommit[]>;
  };
  email: {
    connect: (config: EmailConfig) => Promise<boolean>;
    fetch: (projectId: string) => Promise<Email[]>;
    classify: (emailId: string) => Promise<EmailType>;
    testConnection: (config: EmailConfig) => Promise<EmailTestResult>;
    onEmailFetched: (cb: (email: Email) => void) => () => void;
  };
  llm: {
    summarize: (
      type: 'code' | 'experiment' | 'latex' | 'email' | 'latex_error',
      content: string,
    ) => Promise<string>;
    classifyEmail: (content: string) => Promise<LLMClassifyEmailResult>;
    parseExperiment: (logContent: string) => Promise<ParsedExperimentData>;
    testConnection: () => Promise<LLMTestResult>;
  };
  dialog: {
    saveFile: (
      defaultName: string,
      filters?: Array<{ name: string; extensions: string[] }>,
    ) => Promise<string | null>;
    openDirectory: () => Promise<string | null>;
    writeFile: (filePath: string, content: string) => Promise<void>;
  };
  latex: {
    getEngineStatus: () => Promise<LatexEngineStatus>;
    ensureEngine: () => Promise<LatexEngineStatus>;
    compile: (source: string) => Promise<LatexCompileResult>;
    compileProject: (projectId: string, mainFile: string) => Promise<LatexCompileResult>;
    getEngineConfig: () => Promise<LatexEngineType>;
    setEngineConfig: (engine: LatexEngineType) => Promise<LatexEngineType>;
    detectSystemEngines: () => Promise<LatexEngineInfo[]>;
    onEngineProgress: (cb: (p: LatexEngineProgress) => void) => () => void;
    onCompileLog: (
      cb: (entry: { stream: 'stdout' | 'stderr'; text: string }) => void,
    ) => () => void;
    // File management
    getStoragePath: () => Promise<{ path: string; isCustom: boolean }>;
    setStoragePath: (path: string | null) => Promise<{ path: string; isCustom: boolean }>;
    importZip: (
      projectId: string,
      zipPath: string,
    ) => Promise<{ files: LatexFileNode[]; mainFile: string | null }>;
    listFiles: (
      projectId: string,
    ) => Promise<{ files: LatexFileNode[]; mainFile: string | null }>;
    readFile: (projectId: string, filePath: string) => Promise<string>;
    readBinaryFile: (projectId: string, filePath: string) => Promise<string>;
    writeFile: (projectId: string, filePath: string, content: string) => Promise<void>;
    deleteFile: (projectId: string, filePath: string) => Promise<void>;
    createFile: (projectId: string, filePath: string, isDirectory: boolean) => Promise<void>;
    renameFile: (projectId: string, oldPath: string, newPath: string) => Promise<void>;
    getMainFile: (projectId: string) => Promise<string | null>;
    setMainFile: (projectId: string, filePath: string) => Promise<void>;
    snapshotProject: (projectId: string) => Promise<LatexVersionFileInput[]>;
    restoreVersion: (
      projectId: string,
      versionId: string,
    ) => Promise<{ restored: number; removed: number; backupVersionId: string }>;
    getFilePath: (file: File) => string;
  };
  notes: {
    list: (projectId: string) => Promise<LatexFileNode[]>;
    read: (projectId: string, path: string) => Promise<string>;
    readBinary: (projectId: string, path: string) => Promise<string>;
    write: (projectId: string, path: string, content: string) => Promise<void>;
    create: (projectId: string, path: string, isDirectory: boolean) => Promise<string>;
    rename: (projectId: string, oldPath: string, newPath: string) => Promise<void>;
    delete: (projectId: string, path: string) => Promise<void>;
    importDialog: (projectId: string) => Promise<string[]>;
    saveImage: (projectId: string, fileName: string, base64: string) => Promise<string>;
    snapshot: (projectId: string) => Promise<NoteSnapshot[]>;
    openFolder: (projectId: string) => Promise<void>;
  };
  mcp: {
    getLaunch: () => Promise<McpLaunch>;
    getConfig: () => Promise<AgentConfig>;
    setAllowWrites: (allow: boolean) => Promise<AgentConfig>;
    listActivity: (projectId: string) => Promise<ChangeLogEntry[]>;
    undoBatch: (batchId: string) => Promise<number>;
    undoSession: (sessionId: string) => Promise<number>;
    onExternalChange: (callback: (changes: ExternalChange[]) => void) => () => void;
  };
  remote: {
    list: () => Promise<RemoteServerList>;
    save: (input: RemoteServerInput, id?: string) => Promise<RemoteServer>;
    delete: (id: string) => Promise<void>;
    install: (id: string) => Promise<{ version: string; result: RemoteSyncResult }>;
    sync: (id: string) => Promise<RemoteSyncResult>;
    listConflicts: (projectId?: string) => Promise<RemoteConflict[]>;
    resolveConflict: (recordId: string, choice: 'remote' | 'local') => Promise<RemoteConflict['status']>;
    onSynced: (callback: (result: RemoteSyncResult | null) => void) => () => void;
  };
  window: {
    /** process.platform in Electron; 'web' in the browser preview. */
    platform: string;
    setTheme: (mode: 'light' | 'dark') => void;
  };
}

declare global {
  interface Window {
    api: PaperPilotAPI;
  }
}

export {};
