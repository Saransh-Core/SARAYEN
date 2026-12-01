import Link from 'next/link';
import { AuthForm } from '../../components/auth/AuthForm';
import { getAuthMode } from '../../lib/auth/mode';

export default function SignUpPage() {
  const local = getAuthMode() === 'local';
  return <main className="auth-page"><section className="auth-panel"><Link className="auth-brand" href="/">sutr <span>distribution OS</span></Link><p className="eyebrow">CREATE ACCOUNT</p><h1>Start with your account.</h1><p className="auth-intro">{local ? 'Create a local account for this laptop. Your distributor administrator must assign your business and role before you can access business data.' : 'Your distributor administrator will assign your business and role after email verification.'}</p><AuthForm mode="sign-up" /></section></main>;
}
