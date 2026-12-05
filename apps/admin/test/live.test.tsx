import { act, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AuthProvider, SocketProvider } from '@dilber/web-kit';
import { FakeSocket, mockApi, renderApp } from '../../../packages/web-kit/test/utils.tsx';
import { AlertsProvider } from '../src/alerts.tsx';
import { Layout } from '../src/Layout.tsx';
import { LiveScreen } from '../src/screens/LiveScreen.tsx';

vi.mock('@dilber/web-kit', async (orig) => ({ ...(await orig<object>()), MapView: (p: any) => <div data-testid="map" data-markers={p.markers.length} /> }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const NOW = Date.UTC(2026, 11, 5, 8, 0);
const me = { user: { id: 'adm_1', role: 'admin', name: 'Ops', phoneVerified: false, status: 'active' } };
const bk = (id: string, state: string, o: object = {}) => ({ id, state, pickup: { lat: 12.97, lng: 77.6, address: 'MG Road' }, hoursBooked: 2, upfrontPaise: 40000, customer: { name: 'Priya S.' }, driver: null, createdAt: NOW, ...o });

function setup(sock = new FakeSocket()) {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  mockApi({
    'GET /me': me,
    'GET /admin/drivers/online': [
      { id: 'd1', name: 'Ravi', lat: 12.98, lng: 77.6, bookingState: null },
      { id: 'd2', name: 'Suresh', lat: 12.96, lng: 77.61, bookingState: 'in_progress' },
    ],
    'GET /admin/bookings': [bk('b1', 'requested'), bk('b2', 'in_progress'), bk('b3', 'completed')],
    'GET /admin/payments': [
      { id: 'p1', kind: 'upfront', status: 'captured', amountPaise: 40000, createdAt: NOW - 3600_000 },
      { id: 'p2', kind: 'extra', status: 'captured', amountPaise: 10000, createdAt: NOW - 1000 },
      { id: 'p3', kind: 'upfront', status: 'created', amountPaise: 60000, createdAt: NOW - 1000 },
    ],
    'GET /admin/drivers': [{ id: 'd9', approvalStatus: 'pending_approval' }],
    'GET /admin/unpaid-extra': [bk('b4', 'awaiting_payment')],
  });
  renderApp(
    <AuthProvider role="admin">
      <SocketProvider connect={() => sock as any}>
        <AlertsProvider>
          <Layout><LiveScreen /></Layout>
        </AlertsProvider>
      </SocketProvider>
    </AuthProvider>,
  );
  return sock;
}

test('stats computed from live data', async () => {
  setup();
  const stat = async (label: RegExp) => within((await screen.findByText(label, { selector: '.lbl' })).closest('.stat') as HTMLElement);
  expect(await (await stat(/online drivers/i)).findByText('2')).toBeInTheDocument();
  expect(await (await stat(/finding driver/i)).findByText('1')).toBeInTheDocument();
  expect(await (await stat(/^on trip$/i)).findByText('1')).toBeInTheDocument();
  expect(await (await stat(/today's revenue/i)).findByText('₹500')).toBeInTheDocument();
});

test('menu badges show pending approvals and unpaid extras', async () => {
  setup();
  expect(await within(await screen.findByRole('link', { name: /drivers/i })).findByText('1')).toBeInTheDocument();
  expect(await within(screen.getByRole('link', { name: /unpaid extras/i })).findByText('1')).toBeInTheDocument();
});

test('admin alert appears with a link to the booking', async () => {
  const sock = setup();
  await screen.findByText(/live bookings/i);
  await vi.waitFor(() => expect(sock.handlers.has('admin:alert')).toBe(true));
  act(() => sock.serverEmit('admin:alert', { kind: 'refund_failed', bookingId: 'b7' }));
  expect(await screen.findByText(/refund failed/i)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /open/i })).toHaveAttribute('href', '/bookings/b7');
});

test('booking update changes the live list', async () => {
  const sock = setup();
  expect(await screen.findByText('Finding driver', { selector: '.pill' })).toBeInTheDocument();
  await vi.waitFor(() => expect(sock.handlers.get('booking:update')?.size).toBe(3));
  act(() => sock.serverEmit('booking:update', bk('b1', 'assigned', { driver: { name: 'Ravi' } })));
  expect(await screen.findByText('Driver coming', { selector: '.pill' })).toBeInTheDocument();
});

test('map shows drivers and waiting customers', async () => {
  setup();
  const map = await screen.findByTestId('map');
  await vi.waitFor(() => expect(map.dataset.markers).toBe('3'));
});
