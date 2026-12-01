'use client';

export default function RoleError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="page" role="alert">
      <div className="empty">
        <h3 className="empty-title">This screen hit a problem</h3>
        <p>Your demo data is still safe. Try again, or choose another page from the menu.</p>
        {process.env.NODE_ENV !== 'production' && <pre className="error-detail">{error.message}</pre>}
        <button className="btn btn-primary btn-md" onClick={reset}><span>Try again</span></button>
      </div>
    </div>
  );
}
