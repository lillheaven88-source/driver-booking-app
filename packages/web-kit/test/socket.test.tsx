import { act, render } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../src/query.ts';
import { SocketProvider } from '../src/socket.tsx';
import { AuthProvider } from '../src/auth.tsx';
import { FakeSocket, mockApi } from './utils.tsx';

afterEach(() => vi.unstubAllGlobals());

async function setup() {
  mockApi({ 'GET /me': { user: { id: 'cus_1', role: 'customer', phoneVerified: true, status: 'active' } } });
  const qc = createQueryClient();
  const sock = new FakeSocket();
  render(
    <QueryClientProvider client={qc}>
      <AuthProvider role="customer">
        <SocketProvider connect={() => sock as any}>
          <p>child</p>
        </SocketProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(sock.handlers.size).toBeGreaterThan(0));
  return { qc, sock };
}

test('booking:update patches the booking cache', async () => {
  const { qc, sock } = await setup();
  act(() => sock.serverEmit('booking:update', { id: 'bkg_1', state: 'assigned' }));
  expect(qc.getQueryData(['booking', 'bkg_1'])).toEqual({ id: 'bkg_1', state: 'assigned' });
});

test('reconnect after a drop refetches everything', async () => {
  const { qc, sock } = await setup();
  const spy = vi.spyOn(qc, 'invalidateQueries');
  act(() => sock.serverEmit('connect'));
  expect(spy).not.toHaveBeenCalled();
  act(() => sock.serverEmit('disconnect'));
  act(() => sock.serverEmit('connect'));
  expect(spy).toHaveBeenCalledWith();
});
