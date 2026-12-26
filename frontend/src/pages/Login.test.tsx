import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider } from '../context/AuthContext';
import Login from './Login';
import { Providers, serve } from '../test/server';

afterEach(cleanup);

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
