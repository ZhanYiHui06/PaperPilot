import { memo, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Lightbulb,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { Button, EmptyState, Markdown, Spinner, cn } from "@renderer/ui";
import { TRANSITIONS } from "@renderer/lib/motion";
import type {
  LatexEngineProgress,
  LatexEngineStatus,
  LatexEngineType,
} from "@shared/types";

export type CompilePhase = "idle" | "compiling" | "success" | "error";

export interface PreviewPanelProps {
  engineStatus: LatexEngineStatus | null;
  engineType: LatexEngineType;
  engineInstalling: boolean;
  engineProgress: LatexEngineProgress[];
  engineError: string | null;
  compilePhase: CompilePhase;
  compileLog: string;
  compileErrors: string[];
  pdfBase64: string | null;
  errorAnalysis?: string;
  analyzingError?: boolean;
  onInstallEngine: () => void;
  onRetryCompile: () => void;
}

/** Keep the tail of long logs: LaTeX reports the fatal error last. */
const LOG_TAIL = 400;

function LogPane({
  log,
  follow,
}: {
  log: string;
  follow?: boolean;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const lines = log ? log.split("\n") : [];
  const hidden = Math.max(0, lines.length - LOG_TAIL);
  const text = hidden ? lines.slice(hidden).join("\n") : log;

  useEffect(() => {
    if (follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [text, follow]);

  return (
    <div
      ref={ref}
      className="min-h-0 flex-1 overflow-auto bg-recessed font-mono text-caption leading-5 text-fg"
    >
      {hidden > 0 && (
        <div className="border-b border-hairline px-4 py-1.5 text-fg-subtle">
          … 省略前 {hidden} 行
        </div>
      )}
      {log ? (
        <pre className="px-4 py-3 break-words whitespace-pre-wrap">{text}</pre>
      ) : (
        <div className="px-4 py-3 text-fg-subtle">等待输出…</div>
      )}
    </div>
  );
}

function StatusBar({
  icon,
  label,
  tone,
  children,
}: {
  icon: React.ReactNode;
  label: React.ReactNode;
  tone?: "success" | "danger" | "muted";
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-hairline bg-canvas pr-1.5 pl-3 [&>svg]:size-3.5">
      <span
        className={cn(
          "flex [&_svg]:size-3.5",
          tone === "success" && "text-success",
          tone === "danger" && "text-danger",
          (!tone || tone === "muted") && "text-fg-subtle",
        )}
      >
        {icon}
      </span>
      <span className="text-caption font-medium text-fg">{label}</span>
      <div className="ml-auto flex items-center gap-1">{children}</div>
    </div>
  );
}

function LogToggle({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}): React.ReactElement {
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={<Terminal />}
      aria-pressed={open}
      onClick={onToggle}
    >
      {open ? "隐藏日志" : "日志"}
    </Button>
  );
}

function PreviewPanelComp(props: PreviewPanelProps): React.ReactElement {
  const {
    engineStatus,
    engineType,
    engineInstalling,
    engineProgress,
    engineError,
    compilePhase,
    compileLog,
    compileErrors,
    pdfBase64,
    errorAnalysis,
    analyzingError,
    onInstallEngine,
    onRetryCompile,
  } = props;
  const [showLog, setShowLog] = useState(false);
  const toggleLog = () => setShowLog((v) => !v);

  // Only Tectonic is managed by the app; system engines need no install step.
  if (
    engineType === "tectonic" &&
    (engineStatus?.installed !== true || engineInstalling)
  ) {
    const last = engineProgress[engineProgress.length - 1];
    const percent =
      last?.stage === "download" && typeof last.percent === "number"
        ? last.percent
        : null;
    return (
      <div className="flex h-full flex-col items-center justify-center p-6">
        {engineInstalling ? (
          <div className="flex w-full max-w-[280px] flex-col items-center gap-3 text-center">
            <Spinner className="size-5" />
            <p className="text-body text-fg">
              {last?.message ?? "正在准备 LaTeX 引擎…"}
            </p>
            {percent !== null && (
              <div className="h-1 w-full overflow-hidden rounded-full bg-recessed">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out"
                  style={{ width: `${percent}%` }}
                />
              </div>
            )}
            {engineError && (
              <p className="w-full rounded-sm bg-danger-soft px-3 py-2 text-left text-caption whitespace-pre-wrap text-danger">
                {engineError}
              </p>
            )}
          </div>
        ) : (
          <EmptyState
            icon={<Download />}
            title="尚未安装 LaTeX 引擎"
            description="编译需要 Tectonic 引擎（约 30 MB），首次编译时按需下载宏包。也可以在设置里改用系统已安装的 TeX。"
            action={
              <Button
                variant="primary"
                icon={<Download />}
                onClick={onInstallEngine}
              >
                安装 Tectonic
              </Button>
            }
          />
        )}
      </div>
    );
  }

  if (compilePhase === "compiling") {
    return (
      <div className="flex h-full flex-col">
        <StatusBar icon={<Spinner />} label="正在编译…">
          <span className="text-caption text-fg-subtle">
            首次编译会下载宏包
          </span>
        </StatusBar>
        <LogPane log={compileLog} follow />
      </div>
    );
  }

  if (compilePhase === "error") {
    return (
      <div className="flex h-full flex-col">
        <StatusBar icon={<AlertTriangle />} tone="danger" label="编译失败">
          <LogToggle open={showLog} onToggle={toggleLog} />
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw />}
            onClick={onRetryCompile}
          >
            重试
          </Button>
        </StatusBar>
        {showLog ? (
          <LogPane log={compileLog} follow />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            {compileErrors.length > 0 && (
              <ul className="flex flex-col overflow-hidden rounded-md border border-danger/25 bg-danger-soft">
                {compileErrors.slice(0, 8).map((err, i) => (
                  <li
                    key={i}
                    className="border-b border-danger/15 px-3 py-2 font-mono text-caption break-words text-danger last:border-b-0"
                  >
                    {err}
                  </li>
                ))}
              </ul>
            )}
            {(analyzingError || errorAnalysis) && (
              <div className="flex gap-2.5 rounded-md border border-hairline bg-surface px-3 py-2.5 shadow-xs">
                <Lightbulb className="mt-0.5 size-4 shrink-0 text-accent" />
                {analyzingError ? (
                  <span className="flex items-center gap-2 text-body text-fg-muted">
                    <Spinner /> 正在分析失败原因…
                  </span>
                ) : (
                  <Markdown className="min-w-0 flex-1">
                    {errorAnalysis ?? ""}
                  </Markdown>
                )}
              </div>
            )}
            {compileErrors.length === 0 &&
              !analyzingError &&
              !errorAnalysis && (
                <p className="text-body text-fg-muted">
                  没有解析到具体错误，查看日志了解详情。
                </p>
              )}
          </div>
        )}
      </div>
    );
  }

  if (compilePhase === "success" && pdfBase64) {
    return (
      <div className="flex h-full flex-col">
        <StatusBar icon={<CheckCircle2 />} tone="success" label="编译成功">
          <LogToggle open={showLog} onToggle={toggleLog} />
        </StatusBar>
        <div className="relative min-h-0 flex-1">
          <iframe
            title="PDF 预览"
            src={`data:application/pdf;base64,${pdfBase64}`}
            className="absolute inset-0 h-full w-full border-0 bg-surface"
          />
          <AnimatePresence>
            {showLog && (
              <motion.div
                key="log"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: TRANSITIONS.enter }}
                exit={{ opacity: 0, transition: TRANSITIONS.leave }}
                className="absolute inset-0 flex flex-col"
              >
                <LogPane log={compileLog} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full items-center justify-center p-6">
      <EmptyState
        icon={<FileText />}
        title="尚未编译"
        description="点击工具栏的「编译」生成 PDF 预览。"
      />
    </div>
  );
}

export const PreviewPanel = memo(PreviewPanelComp);
