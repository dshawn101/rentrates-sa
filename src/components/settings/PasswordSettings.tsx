import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { rejectBreachedPassword } from '../../lib/pwned-password';
import { GlassInput } from '../ui/GlassInput';
import { GlassButton } from '../ui/GlassButton';

export function PasswordSettings() {
  const { updatePassword } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage('');
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await rejectBreachedPassword(password);
      await updatePassword(password);
      setPassword('');
      setConfirmPassword('');
      setMessage('Password updated.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update your password. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <GlassInput label="New password" type="password" autoComplete="new-password" minLength={8} value={password} onChange={e => setPassword(e.target.value)} disabled={busy} />
      <GlassInput label="Confirm new password" type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} disabled={busy} />
      <GlassButton type="submit" isLoading={busy}>Update password</GlassButton>
      {message && <p role="status" className="text-sm text-emerald-200">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
    </form>
  );
}
