import { Component } from 'react'
import { ErrorState } from './ErrorState'

/**
 * Class-based React Error Boundary providing user-friendly fallback UI
 * without exposing raw stack traces.
 */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(_error) {
    // Error captured cleanly by UI boundary
  }

  handleRetry = () => {
    this.setState({ hasError: false })
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[60vh] items-center justify-center px-4 py-12">
          <ErrorState
            title="Unable to render this view"
            message="An unexpected UI interruption occurred. Reload or retry to continue browsing Watchio."
            onRetry={this.handleRetry}
          />
        </div>
      )
    }

    return this.props.children
  }
}
