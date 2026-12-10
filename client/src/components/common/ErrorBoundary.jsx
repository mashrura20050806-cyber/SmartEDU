import { Component } from 'react';

/**
 * Without a boundary, one render error (for example reading a field that an API response lacks) unmounts the
 * whole React tree and leaves a blank page. This keeps the shell alive and shows what happened instead.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('Page crashed:', error, info?.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="form-error" role="alert" style={{ margin: '24px 0' }}>
        <strong>Something went wrong on this page.</strong>
        <p style={{ margin: '6px 0 12px' }}>{error.message || 'Unexpected error.'}</p>
        <button type="button" className="button button-secondary" onClick={() => this.setState({ error: null })}>Try again</button>
        {' '}
        <button type="button" className="button button-secondary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
