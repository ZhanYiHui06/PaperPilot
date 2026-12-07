import { memo, useMemo } from 'react';
import { FileTree, type FileTreeOps } from '@renderer/components/shared/FileTree';
import type { LatexFileNode } from '@shared/types';

interface FileTreePanelProps {
  projectId: string;
  files: LatexFileNode[];
  activeFile: string | null;
  onFileSelect: (filePath: string) => void;
  onRefresh: () => void;
  onImportZip: (zipPath: string) => void;
}

/** The LaTeX project's files: the shared tree wired to the LaTeX file API. */
function FileTreePanelComp({
  projectId,
  files,
  activeFile,
  onFileSelect,
  onRefresh,
  onImportZip,
}: FileTreePanelProps): React.ReactElement {
  const ops = useMemo<FileTreeOps>(
    () => ({
      create: (path, isDir) => window.api.latex.createFile(projectId, path, isDir),
      rename: (from, to) => window.api.latex.renameFile(projectId, from, to),
      remove: (path) => window.api.latex.deleteFile(projectId, path),
      setMain: (path) => window.api.latex.setMainFile(projectId, path),
    }),
    [projectId],
  );

  const importZip = (file: File | undefined): void => {
    if (!file || !/\.zip$/i.test(file.name)) return;
    const zipPath = window.api.latex.getFilePath(file);
    if (zipPath) onImportZip(zipPath);
  };

  const pickZip = (): void => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip';
    input.onchange = () => importZip(input.files?.[0]);
    input.click();
  };

  return (
    <FileTree
      files={files}
      activeFile={activeFile}
      onFileSelect={onFileSelect}
      onRefresh={onRefresh}
      ops={ops}
      onCreated={onFileSelect}
      onDropFiles={files.length === 0 ? (dropped) => importZip(dropped[0]) : undefined}
      emptyHint={{
        text: (
          <>
            拖入 LaTeX 模板压缩包
            <br />
            或点击选择 .zip 文件
          </>
        ),
        onClick: pickZip,
      }}
    />
  );
}

export const FileTreePanel = memo(FileTreePanelComp);
