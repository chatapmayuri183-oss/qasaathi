import { Component } from 'react';

/**
 * Keeps a crash in one part of the app from emptying the whole window. "part" names a card on a page, "whole" is the
 * last safety net around everything. Opening another page ("at") clears the message.
 */
export class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  componentDidUpdate(before) { if (this.state.error && before.at !== this.props.at) this.setState({ error: null }); }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { part, whole } = this.props;
    return (
      <section className="card space-y-3 !p-5 text-sm" role="alert">
        <h2 className="text-base font-semibold">{part ? `“${part}” could not be shown` : whole ? 'QASaathi could not be shown' : 'This page could not be shown'}</h2>
        <p>{part ? 'The rest of the page still works.' : whole ? 'Your saved data is safe.' : 'The other pages still work, and your saved data is safe.'} Reload the page first.</p>
        <p className="text-2">Running QASaathi on your own computer? The page may be newer than the server. In the project folder, stop <code>npm run dev</code> with Ctrl+C, run <code>npm run update</code>, then <code>npm run dev</code>.</p>
        <p className="text-xs text-2">Details: {String(error?.message || error)}</p>
        <button type="button" className="btn" onClick={() => window.location.reload()}>Reload the page</button>
      </section>
    );
  }
}
