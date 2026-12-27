import { Link } from 'react-router-dom';
import { Brand } from '../components/ui/Brand';
import { PublicFooter } from '../components/legal/PublicFooter';
import { useAuth } from '../hooks/useAuth';

export function NotFound() {
  const { user } = useAuth();
  const home = user ? '/dashboard' : '/';

  return (
    <div className="min-h-screen bg-[#0f0c1b] text-slate-200">
      <header className="max-w-4xl mx-auto px-6 py-7 flex flex-wrap gap-4 items-center justify-between">
        <Link to={home} aria-label={user ? 'PubléStudio dashboard' : 'PubléStudio home'}>
          <Brand />
        </Link>
        <Link to={home} className="text-sm text-purple-300">
          {user ? 'Back to dashboard' : 'Back to home'}
        </Link>
      </header>
      <main className="max-w-3xl mx-auto px-6 py-16 space-y-6">
        <p className="text-sm uppercase tracking-widest text-purple-300">Page not found</p>
        <h1 className="text-4xl font-bold text-white">This page is not in PubléStudio.</h1>
        <p className="text-slate-400 leading-7">
          The address may be mistyped, or the page may have moved. You can return home, open Help Center, or sign in to your writing workspace.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link to={home} className="glass-button">
            {user ? 'Open dashboard' : 'Go to home'}
          </Link>
          <Link to="/help" className="glass-button-secondary">
            Help Center
          </Link>
          {!user && (
            <Link to="/auth/login" className="glass-button-ghost">
              Sign in
            </Link>
          )}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
