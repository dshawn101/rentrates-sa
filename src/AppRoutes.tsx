import { Navigate, Route, Routes } from 'react-router-dom';
import { SeriesBible } from './pages/SeriesBible';
import { AuthorGuidePage } from './pages/AuthorGuidePage';
import { WritingGoalsPage } from './pages/WritingGoalsPage';
import { AIProviders } from './pages/AIProviders';
import { HelpCenter } from './pages/HelpCenter';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { WorkspaceRedirect } from './components/navigation/WorkspaceRedirect';
import { Legal } from './pages/Legal';
import { Pricing } from './pages/Pricing';
import { Features } from './pages/Features';
import { Roadmap } from './pages/Roadmap';
import { Contact } from './pages/Contact';
import { Welcome } from './pages/Welcome';
import { NotFound } from './pages/NotFound';

import { Login } from './pages/auth/Login';
import { Signup } from './pages/auth/Signup';
import { ForgotPassword } from './pages/auth/ForgotPassword';
import { ResetPassword } from './pages/auth/ResetPassword';

import { Profile } from './pages/Profile';
import { MyBooks } from './pages/MyBooks';
import { Dashboard } from './pages/Dashboard';
import { BookWizard } from './pages/book/BookWizard';
import { Transparency } from './pages/Transparency';
import { Billing } from './pages/Billing';

export function AppRoutes() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/" element={<Welcome />} />
      <Route path="/auth/login" element={<Login />} />
      <Route path="/auth/signup" element={<Signup />} />
      <Route path="/auth/forgot" element={<ForgotPassword />} />
      <Route path="/auth/reset" element={<ResetPassword />} />
      <Route path="/legal/:document" element={<Legal />} />
      <Route path="/pricing" element={<Pricing />} />
      <Route path="/features" element={<Features />} />
      <Route path="/roadmap" element={<Roadmap />} />
      <Route path="/help" element={<HelpCenter />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/transparency" element={<Transparency />} />

      {/* Protected Routes */}
      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/series-bible-workspace" element={<SeriesBible />} />
        <Route path="/books" element={<MyBooks />} />
        <Route path="/author-guide" element={<AuthorGuidePage />} />
        <Route path="/writing-goals" element={<WritingGoalsPage />} />
        <Route path="/ai-providers" element={<AIProviders />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/billing" element={<Billing />} />
        <Route path="/settings" element={<Profile />} />
        <Route path="/book/:id" element={<BookWizard />} />
      </Route>

      {/* Aliases and unmatched routes */}
      <Route path="/workspace" element={<WorkspaceRedirect />} />
      <Route path="/workspace/*" element={<WorkspaceRedirect />} />
      <Route path="/login" element={<Navigate to="/auth/login" replace />} />
      <Route path="/signup" element={<Navigate to="/auth/signup" replace />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
