import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { RequireRole } from './RequireRole';
import { useAuthStore, type AuthUser } from '../store/auth.store';

/**
 * Route-level authorization for the batch module: the same gate App.tsx wraps
 * `/batches` and `/batches/:batchId` in. A direct URL visit by a role outside
 * the allowed set must land on that role's own dashboard instead of the
 * protected content.
 */

afterEach(() => cleanup());

const makeUser = (role: AuthUser['role']): AuthUser => ({
  id: 'user-1',
  email: 'someone@example.com',
  username: 'someone',
  role,
  isEmailVerified: true,
  verificationStatus: 'APPROVED',
});

const setSession = (user: AuthUser | null, isBootstrapping = false) => {
  useAuthStore.setState({
    user,
    isAuthenticated: user !== null,
    accessToken: user ? 'token' : null,
    isBootstrapping,
  });
};

/** Mirrors the App.tsx route tree the batch pages live in. */
const renderBatchesRoute = () =>
  render(
    <MemoryRouter initialEntries={['/batches']}>
      <Routes>
        <Route element={<RequireRole roles={['ADMIN', 'HR']} />}>
          <Route path="/batches" element={<div>batch directory</div>} />
        </Route>
        <Route path="/dashboard" element={<div>own dashboard</div>} />
      </Routes>
    </MemoryRouter>,
  );

describe('RequireRole — batch route (ADMIN, HR)', () => {
  it('lets an ADMIN straight through', () => {
    setSession(makeUser('ADMIN'));
    renderBatchesRoute();
    expect(screen.getByText('batch directory')).toBeTruthy();
  });

  it('lets an HR through', () => {
    setSession(makeUser('HR'));
    renderBatchesRoute();
    expect(screen.getByText('batch directory')).toBeTruthy();
  });

  it('blocks an INTERN with a direct URL and sends them to their dashboard', () => {
    setSession(makeUser('INTERN'));
    renderBatchesRoute();
    expect(screen.queryByText('batch directory')).toBeNull();
    expect(screen.getByText('own dashboard')).toBeTruthy();
  });

  it('blocks a GPM with a direct URL', () => {
    setSession(makeUser('GPM'));
    renderBatchesRoute();
    expect(screen.queryByText('batch directory')).toBeNull();
    expect(screen.getByText('own dashboard')).toBeTruthy();
  });

  it('blocks an unauthenticated visitor', () => {
    setSession(null);
    renderBatchesRoute();
    expect(screen.queryByText('batch directory')).toBeNull();
  });

  it('shows the bootstrapping spinner instead of flashing a redirect', () => {
    setSession(makeUser('ADMIN'), true);
    const { container } = renderBatchesRoute();

    expect(container.querySelector('.animate-spin')).toBeTruthy();
    expect(screen.queryByText('batch directory')).toBeNull();
    expect(screen.queryByText('own dashboard')).toBeNull();
  });
});
