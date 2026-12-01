import Link from 'next/link';
import { AuthForm } from '../../components/auth/AuthForm';

export default function SignInPage() {
  return <main className="auth-page"><section className="auth-panel"><Link className="auth-brand" href="/">sutr <span>distribution OS</span></Link><p className="eyebrow">ACCOUNT ACCESS</p><h1>Welcome back.</h1><p className="auth-intro">Sign in with the email address linked to your Sutr account.</p><AuthForm mode="sign-in" /></section></main>;
}
