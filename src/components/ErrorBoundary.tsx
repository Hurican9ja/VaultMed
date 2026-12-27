import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Check, Copy, Home, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  copied: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || 'Unexpected app error',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('VaultMed crash boundary caught:', error, info);
  }

  private handleCopy = () => {
    const route = typeof window !== 'undefined' ? window.location.pathname : '/';
    const details = `VaultMed Error\nPage: ${route}\nMessage: ${this.state.message || 'Unknown error'}\nTime: ${new Date().toISOString()}`;
    void navigator.clipboard
      ?.writeText(details)
      .then(() => {
        this.setState({ copied: true });
        setTimeout(() => this.setState({ copied: false }), 2500);
      })
      .catch(() => {});
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-900">Something went wrong</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Don&apos;t worry — your family&apos;s reports and medicines are completely safe. Tap{' '}
              <strong>Reload VaultMed</strong> to try again.
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-12 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Reload VaultMed
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  window.location.href = '/';
                }}
                className="min-h-11 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Home className="w-4 h-4" aria-hidden="true" />
                Go to Home
              </button>
              <button
                type="button"
                onClick={this.handleCopy}
                className="min-h-11 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {this.state.copied ? (
                  <Check className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )}
                {this.state.copied ? 'Copied!' : 'Copy Error Info'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
