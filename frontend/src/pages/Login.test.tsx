import { afterEach, expect, test } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { useQueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '../context/AuthContext';
import Dashboard from './Dashboard';
import Login from './Login';
import { accounts, Providers, serve } from '../test/server';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

test.each([
  ['a wrong password', { status: 401, data: { message: 'Invalid email or password' } }, 'Invalid email or password'],
  ['a server that is down', 'down', /can't reach the server/],
  ['services that are down behind the gateway', { status: 503, data: { message: 'x' } }, /can't reach the server/],
  ['a server that never answers', 'timeout', /too long to answer/],
] as const)('explains %s and keeps what was typed', async (_name, answer, message) => {
  const user = userEvent.setup();
  const requests = serve(() => answer);
  const page = window.location.href;
  render(<AuthProvider><Login /></AuthProvider>, { wrapper: Providers });

  await user.type(screen.getByRole('textbox', { name: /Email/ }), 'john.doe@example.com');
  await user.type(screen.getByLabelText(/Password/), 'nope');
  await user.click(screen.getByRole('button', { name: 'Sign In' }));

  await screen.findByText(message);
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: /Email/ }).value).toBe('john.doe@example.com');
  expect(window.location.href).toBe(page);
  expect(requests[0].timeout).toBeGreaterThan(0);
});

test("signing in on the same tab doesn't show the last person's balances", async () => {
  const user = userEvent.setup();
  let balance = 5420.5;
  serve((method, path) => {
    if (method === 'POST') return { status: 200, data: { accessToken: 'a', refreshToken: 'r', user: { firstName: 'Robin' } } };
    if (path === '/accounts') return { status: 200, data: [{ ...accounts[0], balance }] };
    return { status: 200, data: path === '/transactions' ? { content: [] } : {} };
  });
  render(
    <AuthProvider>
      <Link to="/">Go to sign in</Link>
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/dashboard" element={<Dashboard />} />
      </Routes>
    </AuthProvider>,
    { wrapper: Providers }
  );
  const signIn = async (email: string) => {
    await user.type(screen.getByRole('textbox', { name: /Email/ }), email);
    await user.type(screen.getByLabelText(/Password/), 'password123');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));
  };

  await signIn('first@example.com');
  expect(await screen.findAllByText('$5,420.50')).not.toHaveLength(0);

  balance = 77;
  await user.click(screen.getByRole('link', { name: 'Go to sign in' }));
  await signIn('second@example.com');
  expect(await screen.findAllByText('$77.00')).not.toHaveLength(0);
  expect(screen.queryByText('$5,420.50')).toBeNull();
}, 20_000);

test('signing out forgets what the app fetched', async () => {
  serve(() => ({ status: 200, data: {} }));
  const { result } = renderHook(() => ({ auth: useAuth(), client: useQueryClient() }), {
    wrapper: ({ children }) => (
      <Providers>
        <AuthProvider>{children}</AuthProvider>
      </Providers>
    ),
  });
  result.current.client.setQueryData(['accounts'], accounts);

  await act(() => result.current.auth.logout());

  expect(result.current.client.getQueryData(['accounts'])).toBeUndefined();
});
