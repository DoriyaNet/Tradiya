import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[Tradiya ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="w-full h-full flex items-center justify-center p-6"
        style={{
          backgroundColor: 'var(--tv-gutter, #060709)',
          color: 'var(--tv-text, #F4F6FA)',
        }}
      >
        <div
          className="w-full max-w-md rounded-xl p-6 flex flex-col gap-4"
          style={{
            backgroundColor: 'var(--tv-surface, #131722)',
            border: '1px solid var(--tv-border, #2A2E39)',
          }}
        >
          <div className="flex flex-col gap-1">
            <h2 className="text-[16px] font-semibold">
              界面渲染异常 / Render Error
            </h2>
            <p
              className="text-[12.5px] leading-relaxed break-all"
              style={{ color: 'var(--tv-text-sec, #9CA3AF)' }}
            >
              {this.state.errorMessage || 'Unexpected UI error'}
            </p>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="tv-btn px-3.5 h-8 text-[13px] cursor-pointer"
              style={{ border: '1px solid var(--tv-border, #2A2E39)' }}
            >
              重试 / Retry
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="tv-btn px-3.5 h-8 text-[13px] font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--tv-accent, #2962FF)',
                color: '#ffffff',
              }}
            >
              刷新页面 / Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
