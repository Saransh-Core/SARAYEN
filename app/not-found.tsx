import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="center-screen">
      <div className="eyebrow">404</div>
      <h1 className="display">This page is not <em>here.</em></h1>
      <p className="lede">The link may be old, or that screen does not exist for your role.</p>
      <Link href="/" className="btn btn-primary btn-lg"><span>Back to Sutr</span></Link>
    </div>
  );
}
