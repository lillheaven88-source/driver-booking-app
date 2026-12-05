import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AuthProvider, SocketProvider } from '@dilber/web-kit';
import { FakeSocket, mockApi, renderApp, Reply } from '../../../packages/web-kit/test/utils.tsx';
import { JobTakeover } from '../src/components/JobTakeover.tsx';

vi.mock('../src/alert.ts', () => ({ startRing: vi.fn(), stopRing: vi.fn(), unlockAudio: vi.fn() }));

let now = 1_000_000;
beforeEach(() => {
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const offer = { bookingId: 'bkg_1', pickup: { lat: 12.97, lng: 77.6, address: 'MG Road' }, distanceKm: 1.2, hours: 2, transmission: 'manual', estimatedEarningPaise: 32000, expiresAt: now + 24_000 };
const me = { user: { id: 'drv_1', role: 'driver', name: 'Ravi', phoneVerified: true, status: 'active' } };

async function setup(extra: object = {}) {
  const sock = new FakeSocket();
  const api = mockApi({ 'GET /me': me, 'GET /driver/offers': [], ...extra });
  renderApp(
    <AuthProvider role="driver"><SocketProvider connect={() => sock as any}><JobTakeover /></SocketProvider></AuthProvider>,
    { extraRoutes: { '/job/:id': <p>job page</p> } },
  );
  await waitFor(() => expect(sock.handlers.has('offer:new')).toBe(true));
  return { sock, api };
}

test('offer takes over the screen with countdown and earning', async () => {
  const { sock } = await setup();
  act(() => sock.serverEmit('offer:new', offer));
  expect(await screen.findByRole('dialog', { name: /new job/i })).toBeInTheDocument();
  expect(screen.getByText('24')).toBeInTheDocument();
  expect(screen.getByText('₹320')).toBeInTheDocument();
  expect(screen.getByText(/MG Road · 1.2 km/)).toBeInTheDocument();
});

test('withdrawn offer closes with a message', async () => {
  const { sock } = await setup();
  act(() => sock.serverEmit('offer:new', offer));
  await screen.findByRole('dialog', { name: /new job/i });
  act(() => sock.serverEmit('offer:withdrawn', { bookingId: 'bkg_1' }));
  expect(await screen.findByText(/taken by another driver/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /accept/i })).not.toBeInTheDocument();
});

test('expired offer disables accept and says missed', async () => {
  const { sock } = await setup();
  act(() => sock.serverEmit('offer:new', offer));
  await screen.findByRole('dialog', { name: /new job/i });
  now += 25_000;
  expect(await screen.findByText(/missed/i, {}, { timeout: 2000 })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /accept/i })).not.toBeInTheDocument();
});

test('accept conflict says taken', async () => {
  const { sock } = await setup({ 'POST /driver/offers/bkg_1/accept': new Reply(409, { code: 'already_taken' }) });
  act(() => sock.serverEmit('offer:new', offer));
  await userEvent.click(await screen.findByRole('button', { name: /accept/i }));
  expect(await screen.findByText(/another driver took this job/i)).toBeInTheDocument();
});

test('accept success opens the job', async () => {
  const { sock } = await setup({ 'POST /driver/offers/bkg_1/accept': { id: 'bkg_1', state: 'assigned' } });
  act(() => sock.serverEmit('offer:new', offer));
  await userEvent.click(await screen.findByRole('button', { name: /accept/i }));
  expect(await screen.findByText('job page')).toBeInTheDocument();
});

test('pending offer from REST shows on mount', async () => {
  await setup({ 'GET /driver/offers': [offer] });
  expect(await screen.findByRole('dialog', { name: /new job/i })).toBeInTheDocument();
});
