import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, componentStack: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary] Uncaught UI runtime error:', error, errorInfo);
    this.setState({ componentStack: errorInfo?.componentStack || '' });
  }

  handleReload = () => {
    window.location.reload();
  };

  handleReset = () => {
    this.setState({ hasError: false, error: null, componentStack: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message = this.state.error?.message || String(this.state.error || 'Unexpected application error');

    return (
      <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-4">
        <div
          role="alert"
          data-testid="app-error-boundary"
          className="max-w-lg w-full bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-800 rounded-2xl shadow-xl p-6 space-y-4"
        >
          <div className="space-y-1">
            <div className="text-xs font-black uppercase tracking-wider text-rose-600 dark:text-rose-400">
              Runtime Protection Active
            </div>
            <h1 className="text-lg font-black text-slate-900 dark:text-white">
              Something went wrong on this screen
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Your saved records are safe. Reload the portal or try returning to the previous view.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 font-mono text-xs text-rose-900 dark:text-rose-200 break-words">
            {message}
          </div>

          {this.state.componentStack && (
            <details className="text-xs text-slate-500 dark:text-slate-400">
              <summary className="cursor-pointer font-bold hover:text-slate-700 dark:hover:text-slate-200">
                Technical details
              </summary>
              <pre className="mt-2 p-2 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto text-[10px] whitespace-pre-wrap">
                {this.state.componentStack.trim()}
              </pre>
            </details>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-black cursor-pointer"
            >
              Reload Portal
            </button>
            <button
              type="button"
              onClick={this.handleReset}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold cursor-pointer"
            >
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
