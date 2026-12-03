import { Component, type ErrorInfo, type ReactNode } from 'react';
import { safeClearLocalPreferences } from '../../utils/safeStorage';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[NEXORA] Caught UI error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetAndReload = () => {
    safeClearLocalPreferences();
    if (window.location.hash) {
      window.location.hash = '#/home';
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#08090D] text-[#F5F5F7] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 shadow-2xl space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#7C5CFF]/15 border border-[#7C5CFF]/35 flex items-center justify-center font-display font-bold text-[#7C5CFF]">
              N
            </div>
            <div>
              <h1 className="font-display text-base font-bold text-white">
                NEXORA CS2 — Холболтын саатал гарлаа
              </h1>
              <p className="text-xs text-[#9699A5]">
                Interface recovery · Дахин ачаалж оролдоно уу
              </p>
            </div>
          </div>

          <p className="rounded-xl border border-white/10 bg-[#17191F] px-3.5 py-2.5 font-mono text-xs text-[#CBD5E1] break-words">
            {this.state.message}
          </p>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 rounded-xl bg-[#7C5CFF] px-4 py-2.5 text-xs font-semibold text-white hover:brightness-110 transition cursor-pointer"
            >
              Дахин ачаалах / Reload
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="rounded-xl border border-white/15 bg-[#17191F] px-4 py-2.5 text-xs font-semibold text-[#F5F5F7] hover:bg-white/10 transition cursor-pointer"
            >
              Тохиргоо сэргээх
            </button>
          </div>
        </div>
      </div>
    );
  }
}
