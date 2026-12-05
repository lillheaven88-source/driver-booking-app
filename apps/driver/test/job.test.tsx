import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AuthProvider, SocketProvider } from '@dilber/web-kit';
import { FakeSocket, mockApi, renderApp, Reply } from '../../../packages/web-kit/test/utils.tsx';
import { EarningsScreen } from '../src/screens/EarningsScreen.tsx';
import { JobScreen } from '../src/screens/JobScreen.tsx';

afterEach(() => vi.unstubAllGlobals());

const me = { user: { id: 'drv_1', role: 'driver', name: 'Ravi', phoneVerified: true, status: 'active' } };
const job = (o: object = {}) => ({
  id: 'bkg_1', state: 'assigned', pickup: { lat: 12.97, lng: 77.6, address: 'MG Road' }, hoursBooked: 2,
  car: { make: 'Maruti', model: 'Swift', regNo: 'KA01AB1234', transmission: 'manual' },
  customer: { id: 'cus_1', name: 'Priya S.', phone: '+919876543210' }, startedAt: null, endedAt: null, ...o,
});

function show(b: object, extra: object = {}, sock?: FakeSocket) {
  const api = mockApi({ 'GET /me': me, 'GET /bookings/bkg_1': b, ...extra });
  const inner = <JobScreen />;
  renderApp(
    <AuthProvider role="driver">{sock ? <SocketProvider connect={() => sock as any}>{inner}</SocketProvider> : inner}</AuthProvider>,
    { path: '/job/:id', route: '/job/bkg_1', extraRoutes: { '/': <p>home page</p> } },
  );
  return api;
}

describe('job screen', () => {
  test('assigned: navigate link, call and arrived', async () => {
    const api = show(job(), { 'POST /driver/bookings/bkg_1/arrived': job({ state: 'arriving' }) });
    expect(await screen.findByRole('link', { name: /navigate/i })).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=12.97,77.6');
    expect(screen.getByRole('link', { name: /call customer/i })).toHaveAttribute('href', 'tel:+919876543210');
    await userEvent.click(screen.getByRole('button', { name: /i've arrived/i }));
    await waitFor(() => expect(api.called('POST /driver/bookings/bkg_1/arrived')).toHaveLength(1));
  });

  test('dropout sends the reason and goes home', async () => {
    const api = show(job(), { 'POST /driver/bookings/bkg_1/dropout': job({ state: 'requested' }) });
    await userEvent.click(await screen.findByRole('button', { name: /can't make it/i }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: /flat tyre/i }));
    await userEvent.click(within(dialog).getByRole('button', { name: /release job/i }));
    await waitFor(() => expect(api.called('POST /driver/bookings/bkg_1/dropout')[0]!.body).toEqual({ reason: 'Flat tyre / vehicle trouble' }));
    expect(await screen.findByText('home page')).toBeInTheDocument();
  });

  test('arriving: wrong code shows tries left; locked shows support text', async () => {
    let n = 0;
    show(job({ state: 'arriving' }), {
      'POST /driver/bookings/bkg_1/start': () => (++n === 1 ? new Reply(400, { code: 'wrong_otp', triesLeft: 3 }) : new Reply(429, { code: 'otp_locked' })),
    });
    const first = (await screen.findAllByRole('textbox'))[0]!;
    await userEvent.click(first);
    await userEvent.keyboard('1111');
    expect(await screen.findByText(/3 tries left/i)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('textbox')[0]!);
    await userEvent.keyboard('2222');
    expect(await screen.findByText(/call support/i)).toBeInTheDocument();
  });

  test('in progress: end trip confirms, posts and shows earning', async () => {
    const api = show(job({ state: 'in_progress', startedAt: Date.now() - 3600_000 }), {
      'POST /driver/bookings/bkg_1/end': job({ state: 'completed' }),
      'GET /driver/earnings': { balance: { earnedPaise: 32000, paidPaise: 0, owedPaise: 32000 }, entries: [{ id: 'l1', bookingId: 'bkg_1', type: 'earning', amountPaise: 32000, note: null, createdAt: Date.now() }] },
    });
    await userEvent.click(await screen.findByRole('button', { name: /end trip/i }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /end trip/i }));
    await waitFor(() => expect(api.called('POST /driver/bookings/bkg_1/end')).toHaveLength(1));
    expect(await screen.findByText('₹320')).toBeInTheDocument();
  });

  test('customer cancellation over the socket shows a notice', async () => {
    const sock = new FakeSocket();
    show(job(), {}, sock);
    await screen.findByRole('button', { name: /i've arrived/i });
    act(() => sock.serverEmit('booking:update', job({ state: 'cancelled' })));
    expect(await screen.findByText(/customer cancelled/i)).toBeInTheDocument();
  });
});

test('earnings list shows owed balance and entries', async () => {
  mockApi({ 'GET /driver/earnings': { balance: { earnedPaise: 496000, paidPaise: 0, owedPaise: 496000 }, entries: [{ id: 'l1', bookingId: 'b', type: 'earning', amountPaise: 32000, note: null, createdAt: Date.UTC(2026, 11, 5, 8) }, { id: 'l2', bookingId: null, type: 'payout', amountPaise: 10000, note: 'UPI', createdAt: Date.UTC(2026, 11, 4, 8) }] } });
  renderApp(<EarningsScreen />);
  expect(await screen.findByText('₹4,960')).toBeInTheDocument();
  expect(screen.getByText('+₹320')).toBeInTheDocument();
  expect(screen.getByText('−₹100')).toBeInTheDocument();
});
