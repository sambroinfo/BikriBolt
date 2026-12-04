import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="workspace-error-card" role="alert">
          <h3 className="workspace-panel-title">Something went wrong</h3>
          <p className="workspace-muted">
            {this.state.message.startsWith('{')
              ? 'Permission or data validation failed. Please sign in again or verify your account access.'
              : this.state.message}
          </p>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => this.setState({ hasError: false, message: '' })}
          >
            Dismiss
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
