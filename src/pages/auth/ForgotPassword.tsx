import { Brand } from '../../components/ui/Brand';
import { supabaseConfigError } from '../../lib/supabase';
import { getAuthErrorMessage } from '../../lib/supabase-config';
import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { GlassCard } from '../../components/ui/GlassCard';
import { GlassInput } from '../../components/ui/GlassInput';
import { GlassButton } from '../../components/ui/GlassButton';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { authDestination, authPagePath } from '../../lib/auth-destination';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const { requestPasswordReset, loading, user } = useAuth();
  const [search] = useSearchParams();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (cause: unknown) {
      setError(getAuthErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  if (user && !loading) return <Navigate to={authDestination(search.get('next'))} replace />;

  return (
    <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 bg-[#0f0c1b]" />
      <div className="w-full max-w-md relative z-10">
        <div className="mb-8 text-center">
          <Link to="/" className="inline-flex mb-6" aria-label="PubléStudio home"><Brand /></Link>
          <h1 className="text-slate-400 text-lg font-normal tracking-normal">Reset your password</h1>
        </div>
        <GlassCard className="p-8">
          {supabaseConfigError && <p role="alert" className="mb-6 text-amber-200">{supabaseConfigError}</p>}
          {sent ? (
            <section aria-label="Password reset email sent" className="space-y-5 text-slate-300 leading-7">
              <p role="status">If that email has a PubléStudio account, we sent a reset link. Open the newest email and choose a new password.</p>
              <Link className="glass-button inline-flex" to={authPagePath('login', search.get('next'))}>Back to sign in</Link>
            </section>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <GlassInput label="Email" type="email" autoComplete="email" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
              {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
              <GlassButton type="submit" className="w-full py-3 text-lg" disabled={!!supabaseConfigError} isLoading={busy}>Send reset link</GlassButton>
            </form>
          )}
          <p className="mt-6 text-center text-sm text-slate-400">
            Remembered it?{' '}
            <Link to={authPagePath('login', search.get('next'))} className="text-primary hover:text-purple-400 font-medium transition-colors">Sign in</Link>
          </p>
        </GlassCard>
      </div>
    </div>
  );
}
