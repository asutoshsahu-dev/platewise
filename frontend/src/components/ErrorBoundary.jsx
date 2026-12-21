import { Component } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { GLASS_NEUTRAL_BTN_CLS, SEMANTIC_GREEN_SUBMIT_CLS } from './GlassControls';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Something went wrong while rendering this screen.',
    };
  }

  componentDidCatch() {
    // Error details are captured in state and displayed gracefully to the user.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-700">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="pw-heading mt-4 text-xl font-bold text-stone-900">
            Unable to load this view
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-600">{this.state.message}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className={`inline-flex min-h-[42px] items-center gap-2 px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className={`inline-flex min-h-[42px] items-center gap-2 px-5 text-sm font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
