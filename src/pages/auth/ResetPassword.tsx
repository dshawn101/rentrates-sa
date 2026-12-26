import { Brand } from '../../components/ui/Brand';
import { supabaseConfigError } from '../../lib/supabase';
import { getAuthErrorMessage } from '../../lib/supabase-config';
import { rejectBreachedPassword } from '../../lib/pwned-password';
import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { GlassCard } from '../../components/ui/GlassCard';
import { GlassInput } from '../../components/ui/GlassInput';
import { GlassButton } from '../../components/ui/GlassButton';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { authDestination } from '../../lib/auth-destination';
import { useToastStore } from '../../store/useToastStore';

export function ResetPassword() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const { updatePassword, loading, user } = useAuth();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const { addToast } = useToastStore();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      addToast('Passwords do not match', 'error');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      await rejectBreachedPassword(password);
      await updatePassword(password);
      addToast('Password updated.', 'success');
      navigate(authDestination(search.get('next')), { replace: true });
    } catch (cause: unknown) {
      const message = getAuthErrorMessage(cause);
      setFormError(message);
      addToast(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 bg-[#0f0c1b]" />
      <div className="w-full max-w-md relative z-10">
        <div className="mb-8 text-center">
          <Link to="/" className="inline-flex mb-6" aria-label="PubléStudio home"><Brand /></Link>
          <h1 className="text-slate-400 text-lg font-normal tracking-normal">Choose a new password</h1>
        </div>
        <GlassCard className="p-8">
          {supabaseConfigError && <p role="alert" className="mb-6 text-amber-200">{supabaseConfigError}</p>}
          {!loading && !user ? (
            <section className="space-y-5 text-slate-300 leading-7">
              <p role="status">Open the newest password-reset email and use its link to choose a new password.</p>
              <Link className="glass-button inline-flex" to="/auth/forgot">Request a new reset link</Link>
            </section>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              {formError && <p role="alert" className="text-sm text-red-200">{formError}</p>}
              <GlassInput label="New password" type="password" autoComplete="new-password" minLength={8} placeholder="••••••••" required value={password} onChange={(e) => setPassword(e.target.value)} />
              <GlassInput label="Confirm new password" type="password" autoComplete="new-password" minLength={8} placeholder="••••••••" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
              <GlassButton type="submit" className="w-full py-3 text-lg" disabled={!!supabaseConfigError || loading} isLoading={busy}>Save new password</GlassButton>
            </form>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
