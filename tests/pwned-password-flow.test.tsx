// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Signup } from '../src/pages/auth/Signup';
import { Login } from '../src/pages/auth/Login';
import { ResetPassword } from '../src/pages/auth/ResetPassword';
import { PasswordSettings } from '../src/components/settings/PasswordSettings';
import { PWNED_PASSWORD_MESSAGE } from '../src/lib/pwned-password';
import { passwordResetRedirect } from '../src/lib/auth-destination';

const m = vi.hoisted(() => ({ signUp: vi.fn(), signIn: vi.fn(), updatePassword: vi.fn(), user: null as null | { id: string } }));
vi.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: m.user, loading: false, signUp: m.signUp, signIn: m.signIn, updatePassword: m.updatePassword }) }));
vi.mock('../src/lib/supabase', () => ({ supabaseConfigError: null }));

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex').toUpperCase();

beforeEach(() => {
  vi.clearAllMocks();
  m.user = null;
  m.signUp.mockResolvedValue({ requiresConfirmation: true });
  m.signIn.mockResolvedValue(undefined);
  m.updatePassword.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('blocks signup when the chosen password appears in a breach and never sends the full hash', async () => {
  const password = 'password';
  const hash = sha1(password);
  const fetchMock = vi.fn().mockImplementation(async () => new Response(`${hash.slice(5)}:99\n`, { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  render(<MemoryRouter><Signup /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'author@example.invalid' } });
  fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  await screen.findByText(PWNED_PASSWORD_MESSAGE);
  expect(m.signUp).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls[0][0]).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
  expect(String(fetchMock.mock.calls[0][0])).not.toContain(hash);
});

it('lets signup continue when the password is not in the range or the breach API is unreachable', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:1\n', { status: 200 })));
  render(<MemoryRouter initialEntries={['/auth/signup']}><Routes><Route path="/auth/signup" element={<Signup />} /></Routes></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'author@example.invalid' } });
  fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'unique-safe-password' } });
  fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'unique-safe-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  await waitFor(() => expect(m.signUp).toHaveBeenCalledWith('author@example.invalid', 'unique-safe-password', undefined));

  cleanup();
  m.signUp.mockClear();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  render(<MemoryRouter><Signup /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'author@example.invalid' } });
  fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'unique-safe-password' } });
  fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'unique-safe-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  await waitFor(() => expect(m.signUp).toHaveBeenCalledTimes(1));
});

it('does not query Have I Been Pwned during normal sign-in', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  render(<MemoryRouter><Login /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'author@example.invalid' } });
  fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(m.signIn).toHaveBeenCalledTimes(1));
  expect(fetchMock).not.toHaveBeenCalled();
});

it('blocks a breached password on reset and account password-update forms', async () => {
  const password = 'password';
  const hash = sha1(password);
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(`${hash.slice(5)}:12\n`, { status: 200 })));
  m.user = { id: 'author' };
  render(<MemoryRouter><ResetPassword /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
  await screen.findByText(PWNED_PASSWORD_MESSAGE);
  expect(m.updatePassword).not.toHaveBeenCalled();

  cleanup();
  render(<PasswordSettings />);
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
  await screen.findByText(PWNED_PASSWORD_MESSAGE);
  expect(m.updatePassword).not.toHaveBeenCalled();
});

it('pins password-reset emails to the approved reset path', () => {
  expect(passwordResetRedirect('https://www.publestudio.com')).toBe('https://www.publestudio.com/auth/reset');
  expect(passwordResetRedirect('https://evil.invalid')).toBe('https://www.publestudio.com/auth/reset');
  expect(passwordResetRedirect('http://localhost:5173')).toBe('http://localhost:5173/auth/reset');
});
