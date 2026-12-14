/**
 * Dev-only mock for window.api when running outside Electron (e.g., TRAE built-in browser).
 * Backed by localStorage so projects/nodes/versions persist across reloads in the same origin.
 *
 * The object is typed as `Window['api']`, so the compiler fails whenever the real IPC surface
 * (src/types/global.d.ts) grows or changes shape — the mock cannot silently drift out of sync.
 */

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
  LatexEngineInfo,
  LatexEngineType,
  LatexFileNode,
} from '@shared/types';
import {
  planAdvance,
  planBranch,
  planEndFlow,
  planGoBack,
  type ProgressPlan,
} from '@shared/progressFlow';

/** Settings > Agent 接入 write switch in the browser preview. */
let mockAgentWrites = false;

const STORAGE_KEY = 'paperpilot-mock-db';

/** One file inside the virtual LaTeX project tree. Binary files store base64 in `content`. */
interface MockLatexFile {
  content: string;
  is_binary: boolean;
}

interface MockNoteFile {
  content: string;
  is_binary: boolean;
  modifiedAt: string;
}

interface MockDB {
  projects: Project[];
  progressNodes: ProgressNode[];
  codeVersions: CodeVersion[];
  experiments: Experiment[];
  latexVersions: LatexVersion[];
  latexVersionFiles: LatexVersionFile[];
  emails: Email[];
  llmConfig: LLMConfig | null;
  emailConfig: EmailConfig | null;
  gitConfig: GitConfig | null;
  appConfig: AppConfig;
  /** Virtual LaTeX project files: projectId → relative path → file. */
  latexFiles: Record<string, Record<string, MockLatexFile>>;
  /** Markdown notes: projectId → relative path → file. Empty folders hold a ".keep". */
  notes: Record<string, Record<string, MockNoteFile>>;
  /** Main .tex file per project. */
  latexMainFile: Record<string, string | null>;
}

function emptyDB(): MockDB {
  return {
    projects: [],
    progressNodes: [],
    codeVersions: [],
    experiments: [],
    latexVersions: [],
    latexVersionFiles: [],
    emails: [],
    llmConfig: {
      id: 'default',
      provider: 'openai',
      api_key: '',
      model: 'deepseek-chat',
      base_url: 'https://api.deepseek.com',
    },
    emailConfig: null,
    gitConfig: { id: 'default', default_repo_path: '' },
    appConfig: { id: 'default', theme: 'light' },
    latexFiles: {},
    latexMainFile: {},
    notes: {},
  };
}

function loadDB(): MockDB {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyDB();
    return { ...emptyDB(), ...JSON.parse(raw) };
  } catch {
    return emptyDB();
  }
}

function saveDB(db: MockDB): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore quota errors
  }
}

function nowISO(): string {
  return new Date().toISOString();
}

function uuid(): string {
  return 'mock-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

export function resetMockDB(): void {
  localStorage.removeItem(STORAGE_KEY);
  // eslint-disable-next-line no-console
  console.info('[PaperPilot mock] localStorage cleared');
}

/** Build a nested LatexFileNode tree from flat relative paths. */
function buildFileTree(paths: string[], mainFile: string | null): LatexFileNode[] {
  const root: LatexFileNode[] = [];
  for (const path of [...paths].sort()) {
    const parts = path.split('/');
    let level = root;
    let prefix = '';
    for (let i = 0; i < parts.length; i += 1) {
      const name = parts[i];
      prefix = prefix ? `${prefix}/${name}` : name;
      const isFile = i === parts.length - 1;
      let node = level.find((n) => n.name === name);
      if (!node) {
        node = isFile
          ? { name, path: prefix, type: 'file', isMain: prefix === mainFile }
          : { name, path: prefix, type: 'directory', children: [] };
        level.push(node);
      }
      if (!isFile) {
        if (!node.children) node.children = [];
        level = node.children;
      }
    }
  }
  return root;
}

export function injectApiMockIfMissing(): void {
  if (typeof window !== 'undefined' && !(window as any).api) {
    const state = loadDB();

    // ─── Migration: replace old-format progress nodes with 6-core-node default ───
    // Detects:
    //   1. Nodes with obsolete phase values (e.g. 'submission')
    //   2. Main-path nodes with dynamic phases (rejected/pending_revise/revised/accepted)
    //      that are still 'pending' — left over from the 10-node pre-seeded format
    const ALL_VALID_PHASES = new Set([
      'ideation', 'coding', 'experiment', 'writing', 'pending_submit',
      'submitted', 'rejected', 'pending_revise', 'revised', 'accepted',
    ]);
    const DYNAMIC_PHASES = new Set(['rejected', 'pending_revise', 'revised', 'accepted']);
    const coreDefaultNodes = [
      { phase: 'ideation', label: '选题', order: 0 },
      { phase: 'coding', label: '编码', order: 1 },
      { phase: 'experiment', label: '实验', order: 2 },
      { phase: 'writing', label: '撰写', order: 3 },
      { phase: 'pending_submit', label: '待投稿', order: 4 },
      { phase: 'submitted', label: '已投稿', order: 5 },
    ];
    const projectIdsWithOldNodes = new Set<string>();
    for (const node of state.progressNodes) {
      if (!ALL_VALID_PHASES.has(node.phase)) {
        projectIdsWithOldNodes.add(node.project_id);
      }
      // 10-node pre-seeded format: dynamic phase on main path with 'pending' status
      if (DYNAMIC_PHASES.has(node.phase) && node.status === 'pending' && !node.parent_branch_id) {
        projectIdsWithOldNodes.add(node.project_id);
      }
    }
    for (const pid of projectIdsWithOldNodes) {
      state.progressNodes = state.progressNodes.filter((n) => n.project_id !== pid);
      for (const node of coreDefaultNodes) {
        state.progressNodes.push({
          id: uuid(),
          project_id: pid,
          phase: node.phase as ProgressNode['phase'],
          label: node.label,
          status: node.order === 0 ? 'in_progress' : 'pending',
          order_index: node.order,
          parent_branch_id: null,
          created_at: nowISO(),
          updated_at: nowISO(),
        });
      }
    }
    // Reset any project with a stale phase value
    for (const p of state.projects) {
      if (!ALL_VALID_PHASES.has(p.phase)) {
        p.phase = 'ideation';
      }
    }
    if (projectIdsWithOldNodes.size > 0) {
      saveDB(state);
    }

    const persist = (): void => saveDB(state);

    // ─── Progress flow: same shared plan as the main process ───
    const runProgressAction = (
      projectId: string,
      makePlan: (nodes: ProgressNode[]) => ProgressPlan,
    ): ProgressFlowResult => {
      const project = state.projects.find((p) => p.id === projectId);
      if (!project) throw new Error('项目不存在');
      const plan = makePlan(state.progressNodes.filter((n) => n.project_id === projectId));
      for (const m of plan.mutations) {
        if (m.kind === 'setStatus') {
          const node = state.progressNodes.find((n) => n.id === m.id);
          if (node) Object.assign(node, { status: m.status, updated_at: nowISO() });
        } else if (m.kind === 'delete') {
          state.progressNodes = state.progressNodes.filter(
            (n) => n.id !== m.id && n.parent_branch_id !== m.id,
          );
        } else {
          state.progressNodes.push({
            id: uuid(),
            project_id: projectId,
            phase: m.input.phase,
            label: m.input.label,
            status: m.input.status ?? 'pending',
            order_index: m.input.order_index,
            parent_branch_id: m.input.parent_branch_id ?? null,
            created_at: nowISO(),
            updated_at: nowISO(),
          });
        }
      }
      if (plan.projectPhase) {
        project.phase = plan.projectPhase;
        project.updated_at = nowISO();
      }
      persist();
      return {
        nodes: state.progressNodes.filter((n) => n.project_id === projectId),
        project: { ...project },
      };
    };

    // ─── Virtual LaTeX file helpers ───
    const filesOf = (projectId: string): Record<string, MockLatexFile> => {
      if (!state.latexFiles[projectId]) state.latexFiles[projectId] = {};
      return state.latexFiles[projectId];
    };
    // ─── Virtual notes helpers ───
    const notesOf = (projectId: string): Record<string, MockNoteFile> => {
      if (!state.notes) state.notes = {};
      if (!state.notes[projectId]) state.notes[projectId] = {};
      return state.notes[projectId];
    };
    const isNote = (p: string): boolean => /\.(md|markdown|txt)$/i.test(p);
    const noteTree = (projectId: string): LatexFileNode[] => {
      const files = notesOf(projectId);
      const strip = (nodes: LatexFileNode[]): LatexFileNode[] =>
        nodes
          .filter((n) => n.name !== '.keep')
          .map((n) =>
            n.type === 'directory'
              ? { ...n, children: strip(n.children ?? []) }
              : { name: n.name, path: n.path, type: 'file' as const, modifiedAt: files[n.path]?.modifiedAt },
          )
          .sort((a, b) => (a.type !== b.type ? (a.type === 'directory' ? -1 : 1) : a.name.localeCompare(b.name, 'zh-CN')));
      return strip(buildFileTree(Object.keys(files), null));
    };
    const uniqueNotePath = (files: Record<string, MockNoteFile>, path: string): string => {
      if (!files[path]) return path;
      const dot = path.lastIndexOf('.');
      const stem = dot > path.lastIndexOf('/') ? path.slice(0, dot) : path;
      const ext = dot > path.lastIndexOf('/') ? path.slice(dot) : '';
      for (let i = 2; ; i++) if (!files[`${stem} ${i}${ext}`]) return `${stem} ${i}${ext}`;
    };
    const now = (): string => new Date().toISOString();

    const mainFileOf = (projectId: string): string | null =>
      state.latexMainFile[projectId] ?? null;

    const api: Window['api'] = {
      db: {
        projects: {
          list: async () =>
            state.projects
              .filter((p) => p.status === 'active')
              .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
          listArchived: async () =>
            state.projects
              .filter((p) => p.status === 'archived')
              .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
          get: async (id: string) => state.projects.find((p) => p.id === id) ?? null,
          create: async (input: CreateProjectInput) => {
            const project: Project = {
              id: uuid(),
              title: input?.title ?? 'Untitled',
              description: input?.description ?? null,
              target_venue: input?.target_venue ?? null,
              tags: input?.tags ?? [],
              phase: 'ideation',
              status: 'active',
              created_at: nowISO(),
              updated_at: nowISO(),
            };
            state.projects.unshift(project);
            // Create default progress nodes — 6 core path phases only.
            // Post-submission phases are created dynamically by user actions.
            const defaultNodes = [
              { phase: 'ideation', label: '选题', order: 0 },
              { phase: 'coding', label: '编码', order: 1 },
              { phase: 'experiment', label: '实验', order: 2 },
              { phase: 'writing', label: '撰写', order: 3 },
              { phase: 'pending_submit', label: '待投稿', order: 4 },
              { phase: 'submitted', label: '已投稿', order: 5 },
            ];
            for (const node of defaultNodes) {
              state.progressNodes.push({
                id: uuid(),
                project_id: project.id,
                phase: node.phase as ProgressNode['phase'],
                label: node.label,
                status: node.order === 0 ? 'in_progress' : 'pending',
                order_index: node.order,
                parent_branch_id: null,
                created_at: nowISO(),
                updated_at: nowISO(),
              });
            }
            persist();
            return project;
          },
          update: async (id: string, input: Partial<Project>) => {
            const idx = state.projects.findIndex((p) => p.id === id);
            if (idx < 0) throw new Error('Project not found');
            state.projects[idx] = { ...state.projects[idx], ...input, updated_at: nowISO() };
            persist();
            return state.projects[idx];
          },
          delete: async (id: string) => {
            state.projects = state.projects.filter((p) => p.id !== id);
            state.progressNodes = state.progressNodes.filter((n) => n.project_id !== id);
            state.codeVersions = state.codeVersions.filter((n) => n.project_id !== id);
            state.experiments = state.experiments.filter((n) => n.project_id !== id);
            const removedVersions = state.latexVersions.filter((n) => n.project_id !== id);
            state.latexVersions = state.latexVersions.filter((n) => n.project_id !== id);
            const removedIds = new Set(removedVersions.map((v) => v.id));
            state.latexVersionFiles = state.latexVersionFiles.filter(
              (f) => !removedIds.has(f.version_id),
            );
            state.emails = state.emails.filter((n) => n.project_id !== id);
            delete state.latexFiles[id];
            delete state.latexMainFile[id];
            persist();
          },
          archive: async (id: string) => {
            const p = state.projects.find((x) => x.id === id);
            if (p) {
              p.status = 'archived';
              p.updated_at = nowISO();
              persist();
            }
          },
          restore: async (id: string) => {
            const p = state.projects.find((x) => x.id === id);
            if (p) {
              p.status = 'active';
              p.updated_at = nowISO();
              persist();
            }
          },
        },
        progressNodes: {
          list: async (projectId: string) =>
            state.progressNodes.filter((n) => n.project_id === projectId),
          create: async (input: CreateProgressNodeInput) => {
            const node: ProgressNode = {
              id: uuid(),
              project_id: input.project_id,
              phase: input.phase,
              label: input.label,
              status: input.status ?? 'pending',
              order_index: input.order_index,
              parent_branch_id: input.parent_branch_id ?? null,
              created_at: nowISO(),
              updated_at: nowISO(),
            };
            state.progressNodes.push(node);
            persist();
            return node;
          },
          update: async (id: string, input: Partial<ProgressNode>) => {
            const idx = state.progressNodes.findIndex((n) => n.id === id);
            if (idx < 0) throw new Error('Node not found');
            state.progressNodes[idx] = {
              ...state.progressNodes[idx],
              ...input,
              updated_at: nowISO(),
            };
            persist();
            return state.progressNodes[idx];
          },
          delete: async (id: string) => {
            state.progressNodes = state.progressNodes.filter(
              (n) => n.id !== id && n.parent_branch_id !== id,
            );
            persist();
          },
          advance: async (projectId: string, phase: ProjectPhase) =>
            runProgressAction(projectId, (nodes) => planAdvance(nodes, projectId, phase)),
          createBranch: async (projectId: string, label: string, startPhase: ProjectPhase) =>
            runProgressAction(projectId, (nodes) => planBranch(nodes, projectId, label, startPhase)),
          goBack: async (projectId: string) => runProgressAction(projectId, planGoBack),
          endFlow: async (projectId: string) => runProgressAction(projectId, planEndFlow),
        },
        codeVersions: {
          list: async (projectId: string) =>
            state.codeVersions.filter((n) => n.project_id === projectId),
          create: async (input: Partial<CodeVersion>) => {
            const v: CodeVersion = {
              id: uuid(),
              project_id: input.project_id ?? '',
              version_label: input.version_label ?? 'v1',
              ai_summary: input.ai_summary ?? null,
              timestamp: input.timestamp ?? nowISO(),
              git_commit_hash: input.git_commit_hash ?? null,
              diff_text: input.diff_text ?? null,
              tags: input.tags ?? null,
              file_content: input.file_content ?? null,
            };
            state.codeVersions.push(v);
            persist();
            return v;
          },
          update: async (id: string, input: Partial<CodeVersion>) => {
            const idx = state.codeVersions.findIndex((n) => n.id === id);
            if (idx < 0) throw new Error('Code version not found');
            state.codeVersions[idx] = { ...state.codeVersions[idx], ...input };
            persist();
            return state.codeVersions[idx];
          },
          delete: async (id: string) => {
            state.codeVersions = state.codeVersions.filter((n) => n.id !== id);
            persist();
          },
        },
        experiments: {
          list: async (projectId: string) =>
            state.experiments.filter((n) => n.project_id === projectId),
          create: async (input: Partial<Experiment>) => {
            const v: Experiment = {
              id: uuid(),
              project_id: input.project_id ?? '',
              name: input.name ?? 'Experiment',
              experiment_type: input.experiment_type ?? 'other',
              dataset: input.dataset ?? null,
              model: input.model ?? null,
              hyperparameters: input.hyperparameters ?? null,
              metrics: input.metrics ?? null,
              notes: input.notes ?? null,
              status: input.status ?? 'running',
              created_at: input.created_at ?? nowISO(),
              updated_at: nowISO(),
            };
            state.experiments.push(v);
            persist();
            return v;
          },
          update: async (id: string, input: Partial<Experiment>) => {
            const idx = state.experiments.findIndex((n) => n.id === id);
            if (idx < 0) throw new Error('Experiment not found');
            state.experiments[idx] = { ...state.experiments[idx], ...input, updated_at: nowISO() };
            persist();
            return state.experiments[idx];
          },
          delete: async (id: string) => {
            state.experiments = state.experiments.filter((n) => n.id !== id);
            persist();
          },
        },
        latexVersions: {
          list: async (projectId: string) =>
            state.latexVersions.filter((n) => n.project_id === projectId),
          create: async (input: Partial<LatexVersion> & { files?: LatexVersionFileInput[] }) => {
            const v: LatexVersion = {
              id: uuid(),
              project_id: input.project_id ?? '',
              version_label: input.version_label ?? 'v1',
              ai_summary: input.ai_summary ?? null,
              timestamp: input.timestamp ?? nowISO(),
              git_commit_hash: input.git_commit_hash ?? null,
            };
            state.latexVersions.push(v);
            for (const file of input.files ?? []) {
              state.latexVersionFiles.push({
                id: uuid(),
                version_id: v.id,
                path: file.path,
                content: file.content,
                is_binary: file.is_binary,
              });
            }
            persist();
            return v;
          },
          delete: async (id: string) => {
            state.latexVersions = state.latexVersions.filter((n) => n.id !== id);
            state.latexVersionFiles = state.latexVersionFiles.filter((f) => f.version_id !== id);
            persist();
          },
          listFiles: async (versionId: string) =>
            state.latexVersionFiles.filter((f) => f.version_id === versionId),
        },
        emails: {
          list: async (projectId: string) =>
            state.emails.filter((n) => n.project_id === projectId),
          create: async (input: Partial<Email>) => {
            const v: Email = {
              id: uuid(),
              project_id: input.project_id ?? '',
              subject: input.subject ?? '(no subject)',
              sender: input.sender ?? '',
              received_at: input.received_at ?? nowISO(),
              email_type: input.email_type ?? null,
              ai_summary: input.ai_summary ?? null,
              is_read: input.is_read ?? 0,
              is_important: input.is_important ?? 0,
              raw_content: input.raw_content ?? null,
              message_id: input.message_id ?? null,
            };
            state.emails.push(v);
            persist();
            return v;
          },
          update: async (id: string, input: Partial<Email>) => {
            const idx = state.emails.findIndex((n) => n.id === id);
            if (idx < 0) throw new Error('Email not found');
            state.emails[idx] = { ...state.emails[idx], ...input };
            persist();
            return state.emails[idx];
          },
          delete: async (id: string) => {
            state.emails = state.emails.filter((n) => n.id !== id);
            persist();
          },
        },
        llmConfig: {
          get: async () => state.llmConfig,
          update: async (config: LLMConfig) => {
            state.llmConfig = { ...(state.llmConfig ?? {}), ...config };
            persist();
          },
        },
        emailConfig: {
          get: async () => state.emailConfig,
          save: async (config: EmailConfig) => {
            state.emailConfig = { ...(state.emailConfig ?? {}), ...config };
            persist();
          },
          delete: async () => {
            state.emailConfig = null;
            persist();
          },
        },
        gitConfig: {
          get: async () => state.gitConfig,
          save: async (config: GitConfig) => {
            state.gitConfig = { ...(state.gitConfig ?? {}), ...config };
            persist();
          },
        },
        appConfig: {
          get: async () => state.appConfig,
          save: async (config: AppConfig) => {
            state.appConfig = { ...state.appConfig, ...config };
            persist();
          },
        },
      },
      git: {
        getStatus: async (): Promise<GitStatus> => ({
          modified: [],
          deleted: [],
          created: [],
          ahead: 0,
          behind: 0,
        }),
        getDiff: async () => '',
        getCommits: async (): Promise<GitCommit[]> => [],
      },
      email: {
        connect: async () => true,
        fetch: async () => [],
        classify: async (): Promise<EmailType> => 'other',
        testConnection: async (): Promise<EmailTestResult> => ({
          success: false,
          message: '浏览器开发模式无法连接 IMAP，请在 Electron 中运行',
        }),
        onEmailFetched: () => () => undefined,
      },
      llm: {
        summarize: async () => '',
        classifyEmail: async (): Promise<LLMClassifyEmailResult> => ({
          type: 'other',
          summary: '',
        }),
        parseExperiment: async (): Promise<ParsedExperimentData> => ({
          dataset: null,
          metric_names: [],
          methods: [],
        }),
        testConnection: async (): Promise<LLMTestResult> => ({
          success: false,
          message: '浏览器开发模式无法调用 LLM，请在 Electron 中运行',
        }),
      },
      dialog: {
        saveFile: async () => null,
        openDirectory: async () => null,
        writeFile: async () => undefined,
      },
      latex: {
        // In browser dev mode there's no real LaTeX engine — surface that
        // honestly so the UI shows the "install engine" path.
        getEngineStatus: async (): Promise<LatexEngineStatus> => ({
          installed: false,
          version: null,
          binaryPath: null,
        }),
        ensureEngine: async () => {
          throw new Error('LaTeX 引擎无法在浏览器开发模式下安装，请在 Electron 中运行');
        },
        compile: async (): Promise<LatexCompileResult> => {
          throw new Error('LaTeX 编译需要 Electron 环境，请在桌面端运行');
        },
        compileProject: async (): Promise<LatexCompileResult> => {
          throw new Error('LaTeX 编译需要 Electron 环境，请在桌面端运行');
        },
        getEngineConfig: async (): Promise<LatexEngineType> => 'tectonic',
        setEngineConfig: async (engine: LatexEngineType) => engine,
        detectSystemEngines: async (): Promise<LatexEngineInfo[]> => [],
        onEngineProgress: () => () => undefined,
        onCompileLog: () => () => undefined,
        // File management — backed by the virtual tree in localStorage
        getStoragePath: async () => ({ path: '/mock/latex-projects', isCustom: false }),
        setStoragePath: async (path: string | null) => ({
          path: path ?? '/mock/latex-projects',
          isCustom: path !== null,
        }),
        importZip: async () => ({ files: [], mainFile: null }),
        listFiles: async (projectId: string) => {
          const files = filesOf(projectId);
          return {
            files: buildFileTree(Object.keys(files), mainFileOf(projectId)),
            mainFile: mainFileOf(projectId),
          };
        },
        readFile: async (projectId: string, filePath: string) =>
          filesOf(projectId)[filePath]?.content ?? '',
        readBinaryFile: async (projectId: string, filePath: string) =>
          filesOf(projectId)[filePath]?.content ?? '',
        writeFile: async (projectId: string, filePath: string, content: string) => {
          filesOf(projectId)[filePath] = { content, is_binary: false };
          persist();
        },
        deleteFile: async (projectId: string, filePath: string) => {
          const files = filesOf(projectId);
          for (const path of Object.keys(files)) {
            if (path === filePath || path.startsWith(`${filePath}/`)) delete files[path];
          }
          if (state.latexMainFile[projectId] === filePath) {
            state.latexMainFile[projectId] = null;
          }
          persist();
        },
        createFile: async (projectId: string, filePath: string, isDirectory: boolean) => {
          // Directories are implicit in the flat path map — only files need an entry.
          if (!isDirectory) {
            filesOf(projectId)[filePath] = { content: '', is_binary: false };
            persist();
          }
        },
        renameFile: async (projectId: string, oldPath: string, newPath: string) => {
          const files = filesOf(projectId);
          const next: Record<string, MockLatexFile> = {};
          for (const [path, file] of Object.entries(files)) {
            if (path === oldPath) next[newPath] = file;
            else if (path.startsWith(`${oldPath}/`)) {
              next[newPath + path.slice(oldPath.length)] = file;
            } else next[path] = file;
          }
          state.latexFiles[projectId] = next;
          const main = state.latexMainFile[projectId];
          if (main === oldPath) state.latexMainFile[projectId] = newPath;
          else if (main && main.startsWith(`${oldPath}/`)) {
            state.latexMainFile[projectId] = newPath + main.slice(oldPath.length);
          }
          persist();
        },
        getMainFile: async (projectId: string) => mainFileOf(projectId),
        setMainFile: async (projectId: string, filePath: string) => {
          state.latexMainFile[projectId] = filePath;
          persist();
        },
        snapshotProject: async (projectId: string) =>
          Object.entries(filesOf(projectId)).map(([path, file]) => ({
            path,
            content: file.content,
            is_binary: file.is_binary,
          })),
        restoreVersion: async (projectId: string, versionId: string) => {
          const snapshot = state.latexVersionFiles.filter((f) => f.version_id === versionId);
          if (snapshot.length === 0) {
            throw new Error('该版本没有文件快照，无法恢复');
          }
          const current = filesOf(projectId);
          // Mirror the main process: save the current state as a backup version first.
          const now = new Date();
          const pad = (n: number): string => String(n).padStart(2, '0');
          const backup: LatexVersion = {
            id: uuid(),
            project_id: projectId,
            version_label: `恢复前自动备份 · ${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
            ai_summary: null,
            timestamp: nowISO(),
            git_commit_hash: null,
          };
          state.latexVersions.push(backup);
          for (const [path, file] of Object.entries(current)) {
            state.latexVersionFiles.push({
              id: uuid(),
              version_id: backup.id,
              path,
              content: file.content,
              is_binary: file.is_binary,
            });
          }
          const next: Record<string, MockLatexFile> = {};
          for (const file of snapshot) {
            next[file.path] = { content: file.content ?? '', is_binary: file.is_binary };
          }
          const restored = snapshot.length;
          const removed = Object.keys(current).filter((path) => !(path in next)).length;
          state.latexFiles[projectId] = next;
          // Re-detect the main file when the previous one no longer exists.
          const main = state.latexMainFile[projectId];
          if (!main || !(main in next)) {
            state.latexMainFile[projectId] =
              Object.keys(next).find((p) => p.endsWith('.tex')) ?? null;
          }
          persist();
          return { restored, removed, backupVersionId: backup.id };
        },
        getFilePath: () => '',
      },
      notes: {
        list: async (projectId) => noteTree(projectId),
        read: async (projectId, path) => {
          const f = notesOf(projectId)[path];
          if (!f) throw new Error(`文件不存在: ${path}`);
          return f.content;
        },
        readBinary: async (projectId, path) => {
          const f = notesOf(projectId)[path];
          if (!f) throw new Error(`文件不存在: ${path}`);
          return f.content;
        },
        write: async (projectId, path, content) => {
          notesOf(projectId)[path] = { content, is_binary: false, modifiedAt: now() };
          persist();
        },
        create: async (projectId, path, isDirectory) => {
          const files = notesOf(projectId);
          let p = path.trim();
          if (!isDirectory && !/\.[^/]+$/.test(p)) p += '.md';
          if (files[p] || files[`${p}/.keep`]) throw new Error(`已存在: ${p}`);
          if (isDirectory) files[`${p}/.keep`] = { content: '', is_binary: false, modifiedAt: now() };
          else {
            const title = (p.split('/').pop() ?? p).replace(/\.[^.]+$/, '');
            files[p] = { content: `# ${title}\n\n`, is_binary: false, modifiedAt: now() };
          }
          persist();
          return p;
        },
        rename: async (projectId, oldPath, newPath) => {
          const files = notesOf(projectId);
          for (const key of Object.keys(files)) {
            if (key === oldPath || key.startsWith(`${oldPath}/`)) {
              files[newPath + key.slice(oldPath.length)] = files[key];
              delete files[key];
            }
          }
          persist();
        },
        delete: async (projectId, path) => {
          const files = notesOf(projectId);
          for (const key of Object.keys(files)) if (key === path || key.startsWith(`${path}/`)) delete files[key];
          persist();
        },
        importDialog: async () => {
          throw new Error('浏览器预览不能打开文件对话框，可以把 .md 文件拖进文件列表');
        },
        saveImage: async (projectId, fileName, base64) => {
          const files = notesOf(projectId);
          const path = uniqueNotePath(files, `assets/${fileName.replace(/[^\w.\u4e00-\u9fa5-]+/g, '-') || 'image.png'}`);
          files[path] = { content: base64, is_binary: true, modifiedAt: now() };
          persist();
          return path;
        },
        snapshot: async (projectId) =>
          Object.entries(notesOf(projectId))
            .filter(([p, f]) => isNote(p) && !f.is_binary)
            .map(([path, f]) => ({ path, content: f.content, modifiedAt: f.modifiedAt })),
        openFolder: async () => {
          throw new Error('浏览器预览没有本地笔记文件夹');
        },
      },
      mcp: {
        getLaunch: async () => ({
          command: '/Applications/PaperPilot.app/Contents/MacOS/PaperPilot',
          script: '/Applications/PaperPilot.app/Contents/Resources/app.asar/out/main/mcp.js',
          dbPath: '~/Library/Application Support/PaperPilot/paperpilot.db',
        }),
        getConfig: async () => ({ allow_writes: mockAgentWrites, updated_at: null }),
        setAllowWrites: async (allow: boolean) => {
          mockAgentWrites = allow;
          return { allow_writes: allow, updated_at: null };
        },
        listActivity: async () => [],
        undoBatch: async () => 0,
        undoSession: async () => 0,
        onExternalChange: () => () => {},
      },
      remote: {
        list: async () => ({ servers: [], bundled_version: '1.0.0' }),
        save: async () => {
          throw new Error('浏览器预览不能绑定远程服务器');
        },
        delete: async () => undefined,
        install: async () => {
          throw new Error('浏览器预览不能连接远程服务器');
        },
        sync: async () => {
          throw new Error('浏览器预览不能连接远程服务器');
        },
        listConflicts: async () => [],
        resolveConflict: async () => 'discarded' as const,
        onSynced: () => () => {},
      },
      window: {
        platform: 'web',
        setTheme: () => undefined,
      },
    };

    (window as any).api = api;

    // Expose reset helper for dev console
    (window as any).__paperpilotResetMock = resetMockDB;
    // eslint-disable-next-line no-console
    console.info(
      '%c[PaperPilot mock]%c Running in browser — using localStorage-backed mock data. ' +
        'Call window.__paperpilotResetMock() to clear.',
      'color:#7c5cff;font-weight:bold',
      'color:inherit',
    );
  }
}
