import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AuthProvider, SocketProvider } from '@dilber/web-kit';
import { FakeSocket, mockApi, renderApp } from '../../../packages/web-kit/test/utils.tsx';

const ensureTracking = vi.fn().mockResolvedValue(undefined);
const goOffline = vi.fn().mockResolvedValue(undefined);
vi.mock('../src/useOnline.ts', () => ({
  useOnline: () => ({ controller: { ensureTracking, goOffline, state: { online: false } }, state: { online: false, missedWhileHidden: false } }),
  stopOnline: async () => goOffline(),
  TEST_LOCATION: { lat: 1, lng: 2 },
}));
vi.mock('../src/alert.ts', () => ({ startRing: vi.fn(), stopRing: vi.fn(), unlockAudio: vi.fn() }));

const { JobScreen } = await import('../src/screens/JobScreen.tsx');
const { JobTakeover } = await import('../src/components/JobTakeover.tsx');

afterEach(() => vi.unstubAllGlobals());
const me = { user: { id: 'drv_1', role: 'driver', name: 'Ravi', phoneVerified: true, status: 'active' } };
const job = { id: 'bkg_1', state: 'assigned', pickup: { lat: 12.97, lng: 77.6, address: 'MG Road' }, hoursBooked: 2, car: null, customer: { id: 'c', name: 'Priya', phone: '+91' }, startedAt: null, endedAt: null };

test('an active job keeps location tracking running (e.g. after a reload)', async () => {
  mockApi({ 'GET /me': me, 'GET /bookings/bkg_1': job });
  renderApp(<AuthProvider role="driver"><JobScreen /></AuthProvider>, { path: '/job/:id', route: '/job/bkg_1' });
  await screen.findByRole('button', { name: /i've arrived/i });
  await waitFor(() => expect(ensureTracking).toHaveBeenCalled());
  expect(screen.getByText(/keep driven on demand open/i)).toBeInTheDocument();
});

test('an offer withdrawn while disconnected closes after the reconnect refetch', async () => {
  const now = Date.now();
  const offer = { bookingId: 'bkg_1', pickup: { lat: 1, lng: 2, address: 'MG Road' }, distanceKm: 1, hours: 2, transmission: 'manual', estimatedEarningPaise: 32000, expiresAt: now + 25_000 };
  let offers: unknown[] = [offer];
  mockApi({ 'GET /me': me, 'GET /driver/offers': () => offers });
  const sock = new FakeSocket();
  renderApp(<AuthProvider role="driver"><SocketProvider connect={() => sock as any}><JobTakeover /></SocketProvider></AuthProvider>);
  await screen.findByRole('dialog', { name: /new job/i });
  await waitFor(() => expect(sock.handlers.has('connect')).toBe(true));
  act(() => sock.serverEmit('connect'));
  act(() => sock.serverEmit('disconnect'));
  offers = [];
  act(() => sock.serverEmit('connect'));
  expect(await screen.findByText(/taken by another driver/i)).toBeInTheDocument();
});
