'use client';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="center-screen" role="alert">
      <div className="eyebrow">SOMETHING WENT WRONG</div>
      <h1 className="display">We could not show <em>this screen.</em></h1>
      <p className="lede">Your demo data is safe in this tab. Try again, or return to the start.</p>
      {process.env.NODE_ENV !== 'production' && <pre className="error-detail">{error.message}</pre>}
      <div className="action-row center">
        <button className="btn btn-primary btn-lg" onClick={reset}><span>Try again</span></button>
        <a className="btn btn-secondary btn-lg" href="/"><span>Back to start</span></a>
      </div>
    </div>
  );
}
