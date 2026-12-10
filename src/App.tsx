import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { NotFound } from './pages/NotFound';
import { ProjectListPage } from './modules/project-list/ProjectListPage';

// Only the home project list loads eagerly; every other page is its own chunk
// so startup only parses what the first screen needs. Heavy dependencies
// (React Flow on the dashboard, CodeMirror in the LaTeX editor and notes,
// react-markdown, the about hero image) stay out of the entry chunk this way.
const pages = {
  dashboard: () => import('./modules/dashboard/DashboardPage'),
  notes: () => import('./modules/notes'),
  code: () => import('./modules/code-manager'),
  experiments: () => import('./modules/experiment-manager'),
  writing: () => import('./modules/latex-editor'),
  submission: () => import('./modules/submission-manager'),
  export: () => import('./modules/data-export'),
  settings: () => import('./modules/settings/SettingsPage'),
  archive: () => import('./modules/archive'),
  about: () => import('./modules/about'),
};

const DashboardPage = lazy(() => pages.dashboard().then((m) => ({ default: m.DashboardPage })));
const NotesPage = lazy(() => pages.notes().then((m) => ({ default: m.NotesPage })));
const CodeManagerPage = lazy(() => pages.code().then((m) => ({ default: m.CodeManagerPage })));
const ExperimentManagerPage = lazy(() =>
  pages.experiments().then((m) => ({ default: m.ExperimentManagerPage })),
);
const LatexEditorPage = lazy(() => pages.writing().then((m) => ({ default: m.LatexEditorPage })));
const SubmissionManagerPage = lazy(() =>
  pages.submission().then((m) => ({ default: m.SubmissionManagerPage })),
);
const DataExportPage = lazy(() => pages.export().then((m) => ({ default: m.DataExportPage })));
const SettingsPage = lazy(() => pages.settings().then((m) => ({ default: m.SettingsPage })));
const ArchivePage = lazy(() => pages.archive().then((m) => ({ default: m.ArchivePage })));
const AboutPage = lazy(() => pages.about().then((m) => ({ default: m.AboutPage })));

/**
 * Warm every page chunk once the first screen is idle, so switching pages
 * later never waits on a chunk (and never shows the empty Suspense fallback).
 */
function usePrefetchPages(): void {
  useEffect(() => {
    const prefetch = (): void => {
      for (const load of Object.values(pages)) void load().catch(() => {});
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(prefetch, { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(prefetch, 500);
    return () => window.clearTimeout(id);
  }, []);
}

/** Suspend only the page area, so the title bar and dashboard chrome stay put. */
function page(element: React.ReactElement): React.ReactElement {
  return <Suspense fallback={null}>{element}</Suspense>;
}

function App(): React.ReactElement {
  usePrefetchPages();

  return (
    <ErrorBoundary>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<ProjectListPage />} />
          <Route path="/project/:id" element={page(<DashboardPage />)}>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<></>} />
            <Route path="notes" element={page(<NotesPage />)} />
            <Route path="code" element={page(<CodeManagerPage />)} />
            <Route path="experiments" element={page(<ExperimentManagerPage />)} />
            <Route path="writing" element={page(<LatexEditorPage />)} />
            <Route path="submission" element={page(<SubmissionManagerPage />)} />
            <Route path="export" element={page(<DataExportPage />)} />
          </Route>
          <Route path="/settings" element={page(<SettingsPage />)} />
          <Route path="/archive" element={page(<ArchivePage />)} />
          <Route path="/about" element={page(<AboutPage />)} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
}

export default App;
