import { Component, ErrorInfo, ReactNode } from 'react';
import { Home, RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from '@renderer/ui';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

interface ErrorFallbackProps {
  error: Error | null;
  onReload: () => void;
  onHome: () => void;
}

function ErrorFallback({ error, onReload, onHome }: ErrorFallbackProps): React.ReactElement {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas p-6">
      <div className="pp-raised mb-4 flex size-10 items-center justify-center rounded-md text-danger">
        <TriangleAlert className="size-5" />
      </div>
      <h1 className="m-0 text-heading font-semibold text-fg-strong">页面出错了</h1>
      <p className="m-0 mt-1 max-w-[56ch] text-center text-body text-fg-muted">{error?.message ?? '发生未知错误'}</p>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" icon={<RefreshCw />} onClick={onReload}>
          刷新页面
        </Button>
        <Button icon={<Home />} onClick={onHome}>
          返回首页
        </Button>
      </div>
      {error?.stack && (
        <details className="mt-8 w-full max-w-[800px] rounded-md bg-surface ring-1 ring-line">
          <summary className="cursor-pointer px-4 py-2.5 text-body text-fg-muted select-none">错误堆栈</summary>
          <pre className="m-0 max-h-[320px] overflow-auto border-t border-hairline px-4 py-3 font-mono text-caption break-words whitespace-pre-wrap text-fg-muted">
            {error.stack}
          </pre>
        </details>
      )}
    </div>
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[ErrorBoundary] Caught error:', error, errorInfo);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleGoHome = (): void => {
    // HashRouter: change the route, then reload to reset the broken tree.
    window.location.hash = '#/';
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <ErrorFallback
        error={this.state.error}
        onReload={this.handleReload}
        onHome={this.handleGoHome}
      />
    );
  }
}
