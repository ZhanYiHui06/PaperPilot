import { memo, forwardRef, useImperativeHandle, useRef } from "react";
import { FileQuestion } from "lucide-react";
import { Spinner } from "@renderer/ui";
import { LatexCodeMirror } from "./LatexCodeMirror";
import type { LatexCodeMirrorHandle } from "./LatexCodeMirror";

export type FileKind = "text" | "pdf" | "image" | "binary";

interface FileViewerProps {
  filePath: string | null;
  fileKind: FileKind;
  textContent: string;
  binaryContent: string | null;
  loading: boolean;
  onChange: (value: string) => void;
}

export type FileViewerHandle = LatexCodeMirrorHandle;

const TEXT_EXTENSIONS = new Set([
  "tex",
  "bib",
  "sty",
  "cls",
  "txt",
  "md",
  "csv",
  "json",
  "js",
  "ts",
  "jsx",
  "tsx",
  "py",
  "sh",
  "bat",
  "yml",
  "yaml",
  "xml",
  "html",
  "css",
  "scss",
  "less",
  "ini",
  "cfg",
  "conf",
  "log",
  "rtf",
  "markdown",
]);

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "webp",
  "svg",
  "ico",
]);

export function getFileKind(filePath: string): FileKind {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (TEXT_EXTENSIONS.has(ext)) return "text";
  // EPS files are images in LaTeX context
  if (ext === "eps") return "image";
  return "binary";
}

function Centered({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-body text-fg-muted">
      {children}
    </div>
  );
}

function LoadingOverlay({ message }: { message: string }): React.ReactElement {
  return (
    <Centered>
      <Spinner />
      <span>{message}</span>
    </Centered>
  );
}

function UnsupportedFile({ ext }: { ext: string }): React.ReactElement {
  return (
    <Centered>
      <FileQuestion className="size-7 text-fg-subtle" />
      <span>不支持预览 .{ext} 文件</span>
    </Centered>
  );
}

function PdfViewer({ base64 }: { base64: string }): React.ReactElement {
  return (
    <iframe
      src={`data:application/pdf;base64,${base64}`}
      title="PDF 预览"
      className="block h-full w-full border-0"
    />
  );
}

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  eps: "application/postscript",
};

function ImageViewer({
  base64,
  ext,
}: {
  base64: string;
  ext: string;
}): React.ReactElement {
  return (
    <div className="flex h-full w-full items-center justify-center overflow-auto bg-recessed p-6">
      <img
        src={`data:${MIME[ext] ?? "image/png"};base64,${base64}`}
        alt="预览"
        className="max-h-full max-w-full rounded-xs object-contain shadow-md"
      />
    </div>
  );
}

function FileViewerComp(
  props: FileViewerProps,
  ref: React.Ref<FileViewerHandle>,
): React.ReactElement {
  const { filePath, fileKind, textContent, binaryContent, loading, onChange } =
    props;
  // Expose the CodeMirror handle for text files (for toolbar insert commands)
  const editorRef = useRef<LatexCodeMirrorHandle>(null);
  useImperativeHandle(
    ref,
    (): FileViewerHandle => ({
      insertAtCursor: (text: string) => {
        editorRef.current?.insertAtCursor(text);
      },
      focus: () => {
        editorRef.current?.focus();
      },
    }),
    [],
  );

  if (loading) {
    return <LoadingOverlay message="正在加载文件..." />;
  }

  if (!filePath) {
    return <Centered>从左侧文件树选择文件，或导入 LaTeX 模板</Centered>;
  }

  if (fileKind === "text") {
    // Use key={filePath} to force remount on file switch — this is the most
    // reliable way to ensure CodeMirror displays the correct content.
    return (
      <LatexCodeMirror
        ref={editorRef}
        key={filePath}
        value={textContent}
        onChange={onChange}
      />
    );
  }

  if (fileKind === "pdf") {
    if (!binaryContent) return <LoadingOverlay message="正在加载 PDF..." />;
    return <PdfViewer base64={binaryContent} />;
  }

  if (fileKind === "image") {
    if (!binaryContent) return <LoadingOverlay message="正在加载图片..." />;
    const ext = filePath.split(".").pop()?.toLowerCase() ?? "png";
    return <ImageViewer base64={binaryContent} ext={ext} />;
  }

  // binary / unsupported
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  return <UnsupportedFile ext={ext} />;
}

export const FileViewer = memo(forwardRef(FileViewerComp));
