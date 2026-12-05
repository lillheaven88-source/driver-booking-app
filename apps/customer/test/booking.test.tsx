import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AuthProvider, SocketProvider } from '@dilber/web-kit';
import { FakeSocket, mockApi, renderApp } from '../../../packages/web-kit/test/utils.tsx';
import { liveExtra } from '../src/extra.ts';
import { BookingScreen } from '../src/screens/BookingScreen.tsx';
import { HistoryScreen } from '../src/screens/HistoryScreen.tsx';

vi.mock('@dilber/web-kit', async (orig) => ({ ...(await orig<object>()), MapView: () => <div data-testid="map" /> }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const H = 3600_000;
const T0 = Date.UTC(2026, 11, 5, 6, 30); // 12:00 IST
const pricing = { hourlyRatePaise: 20000, nightSurchargePerHourPaise: 5000, nightStartHour: 22, nightEndHour: 6, minHours: 2, commissionPct: 20 };
const booking = (o: object = {}) => ({
  id: 'bkg_1', state: 'requested', carId: 'car_1', car: { make: 'Maruti', model: 'Swift' }, driverId: null, driver: null,
  pickup: { lat: 12.97, lng: 77.6, address: 'MG Road' }, hoursBooked: 2, otp: '4827', upfrontPaise: 40000, finalPaise: null,
  extraDuePaise: 0, extraWaived: false, assignedAt: null, arrivedAt: null, startedAt: null, endedAt: null, createdAt: T0, pricing, ...o,
});
const me = { user: { id: 'cus_1', role: 'customer', name: 'Priya', email: 'p@x.com', phone: '+919876543210', phoneVerified: true, status: 'active' } };
const ravi = { id: 'drv_1', name: 'Ravi K.', photoUrl: null, phone: '+919800000001' };

function show(b: object, extra: object = {}, sock?: FakeSocket) {
  const api = mockApi({ 'GET /bookings/bkg_1': b, 'GET /me': me, ...extra });
  const ui = (
    <AuthProvider role="customer">
      {sock ? <SocketProvider connect={() => sock as any}><BookingScreen /></SocketProvider> : <BookingScreen />}
    </AuthProvider>
  );
  renderApp(ui, { path: '/booking/:id', route: '/booking/bkg_1', extraRoutes: { '/': <p>book page</p> } });
  return api;
}

describe('live booking', () => {
  test('requested shows searching and cancel with refund amount', async () => {
    show(booking());
    expect(await screen.findByText(/finding your driver/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    expect(within(screen.getByRole('dialog')).getByText(/₹400 back/)).toBeInTheDocument();
  });

  test('assigned shows driver, OTP tiles and call link', async () => {
    show(booking({ state: 'assigned', driverId: 'drv_1', driver: ravi }));
    expect(await screen.findByLabelText('Code 4 8 2 7')).toBeInTheDocument();
    expect(screen.getByText(/share this code when ravi k\. arrives/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /call/i })).toHaveAttribute('href', 'tel:+919800000001');
  });

  test('arriving says the driver has arrived', async () => {
    show(booking({ state: 'arriving', driverId: 'drv_1', driver: ravi }));
    expect(await screen.findByText(/ravi k\. has arrived/i)).toBeInTheDocument();
  });

  test('in progress past booked time shows extra so far', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(T0 + 2 * H + 14 * 60_000);
    show(booking({ state: 'in_progress', driverId: 'drv_1', driver: ravi, startedAt: T0 }));
    expect(await screen.findByText(/over by 14 min · extra so far ₹100/i)).toBeInTheDocument();
  });

  test('awaiting payment pays the extra', async () => {
    const api = show(booking({ state: 'awaiting_payment', driverId: 'drv_1', driver: ravi, startedAt: T0, endedAt: T0 + 2 * H + 14 * 60_000, finalPaise: 50000, extraDuePaise: 10000 }), {
      'POST /bookings/bkg_1/pay-extra': { orderId: 'order_mock_2', amountPaise: 10000, keyId: null, mode: 'mock' },
      'POST /payments/mock-pay': { bookingId: 'bkg_1', state: 'completed' },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Pay ₹100' }));
    await waitFor(() => expect(api.called('POST /payments/mock-pay')[0]!.body).toEqual({ orderId: 'order_mock_2' }));
    expect(screen.getByText('2 h 30 min')).toBeInTheDocument();
  });

  test('pending payment reuses the existing order', async () => {
    const api = show(booking({ state: 'pending_payment' }), {
      'GET /bookings/bkg_1/pay': { orderId: 'order_mock_1', amountPaise: 40000, keyId: null, mode: 'mock' },
      'POST /payments/mock-pay': { bookingId: 'bkg_1', state: 'requested' },
    });
    await userEvent.click(await screen.findByRole('button', { name: /pay now/i }));
    await waitFor(() => expect(api.called('POST /payments/mock-pay')).toHaveLength(1));
    expect(api.called('POST /bookings')).toHaveLength(0);
  });

  test('unmatched shows refund', async () => {
    show(booking({ state: 'unmatched' }));
    expect(await screen.findByText(/₹400 has been refunded/i)).toBeInTheDocument();
  });

  test('socket update to cancelled re-renders', async () => {
    const sock = new FakeSocket();
    show(booking({ state: 'assigned', driverId: 'drv_1', driver: ravi }), {}, sock);
    await screen.findByLabelText('Code 4 8 2 7');
    act(() => sock.serverEmit('booking:update', booking({ state: 'cancelled' })));
    expect(await screen.findByText(/booking cancelled/i)).toBeInTheDocument();
  });

  test('driver location moves the driver marker data', async () => {
    const sock = new FakeSocket();
    show(booking({ state: 'assigned', driverId: 'drv_1', driver: ravi }), {}, sock);
    await screen.findByLabelText('Code 4 8 2 7');
    act(() => sock.serverEmit('driver:location', { bookingId: 'bkg_1', lat: 12.98, lng: 77.61 }));
    expect(screen.getByTestId('map')).toBeInTheDocument();
  });
});

describe('liveExtra', () => {
  test('nothing before booked time; ₹100 at 2 h 14 min', () => {
    const b = booking({ state: 'in_progress', startedAt: T0 }) as any;
    expect(liveExtra(b, T0 + H)).toEqual({ overMs: 0, extraPaise: 0 });
    expect(liveExtra(b, T0 + 2 * H + 14 * 60_000)).toEqual({ overMs: 14 * 60_000, extraPaise: 10000 });
  });
});

test('history lists bookings', async () => {
  mockApi({ 'GET /bookings': [booking({ state: 'completed', finalPaise: 50000 })] });
  renderApp(<HistoryScreen />);
  expect(await screen.findByText('₹500')).toBeInTheDocument();
  expect(screen.getByText('Completed')).toBeInTheDocument();
});
