import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mockApi, renderApp } from '../../../packages/web-kit/test/utils.tsx';
import { AuthProvider } from '@dilber/web-kit';
import { BookScreen as Screen } from '../src/screens/BookScreen.tsx';

const BookScreen = () => <AuthProvider role="customer"><Screen /></AuthProvider>;

vi.mock('@dilber/web-kit', async (orig) => ({ ...(await orig<object>()), MapView: () => <div data-testid="map" /> }));

const ist = (h: number, m: number) => Date.UTC(2026, 11, 5, h, m) - 330 * 60_000;
const settings = { hourlyRatePaise: 20000, nightSurchargePerHourPaise: 5000, nightStartHour: 22, nightEndHour: 6, minHours: 2 };
const swift = { id: 'car_1', make: 'Maruti', model: 'Swift', regNo: 'KA01AB1234', transmission: 'manual' };
const me = { user: { id: 'cus_1', role: 'customer', name: 'Priya', email: 'p@x.com', phone: '+919876543210', phoneVerified: true, status: 'active' } };

let now = ist(11, 30);
beforeEach(() => {
  now = ist(11, 30);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const base = (extra: object = {}) => ({ 'GET /bookings': [], 'GET /cars': [swift], 'GET /settings/public': settings, 'GET /me': me, 'GET /config/public': { devTools: true, paymentsMode: 'mock' }, ...extra });

test('price for 2 h in the day is ₹400', async () => {
  mockApi(base());
  renderApp(<BookScreen />);
  expect(await screen.findByText('₹400')).toBeInTheDocument();
  expect(screen.queryByText(/night charge/i)).not.toBeInTheDocument();
});

test('2 h starting 21:30 includes night charge', async () => {
  now = ist(21, 0); // start = now + 30 min
  mockApi(base());
  renderApp(<BookScreen />);
  expect(await screen.findByText('₹475')).toBeInTheDocument();
  expect(screen.getByText(/night charge/i)).toBeInTheDocument();
});

test('hours cannot go below the minimum', async () => {
  mockApi(base());
  renderApp(<BookScreen />);
  expect(await screen.findByRole('button', { name: /decrease/i })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: /increase/i }));
  expect(await screen.findByText('₹600')).toBeInTheDocument();
});

test('no car shows an add-car link', async () => {
  mockApi(base({ 'GET /cars': [] }));
  renderApp(<BookScreen />);
  expect(await screen.findByRole('link', { name: /add your car/i })).toHaveAttribute('href', '/cars');
});

test('without a car, the disabled button says why', async () => {
  mockApi(base({ 'GET /cars': [] }));
  renderApp(<BookScreen />);
  expect(await screen.findByRole('button', { name: /find a driver/i })).toBeDisabled();
  expect(screen.getByText(/add your car first/i)).toBeInTheDocument();
});

test('submit creates the booking, pays with mock and opens the booking', async () => {
  const api = mockApi(
    base({
      'POST /bookings': { booking: { id: 'bkg_1' }, order: { orderId: 'order_mock_1', amountPaise: 40000, keyId: null, mode: 'mock' } },
      'POST /payments/mock-pay': { bookingId: 'bkg_1', state: 'requested' },
    }),
  );
  renderApp(<BookScreen />, { extraRoutes: { '/booking/:id': <p>live booking</p> } });
  await userEvent.click(await screen.findByRole('button', { name: /find a driver/i }));
  expect(await screen.findByText('live booking')).toBeInTheDocument();
  const body = api.called('POST /bookings')[0]!.body;
  expect(body).toMatchObject({ carId: 'car_1', hours: 2, lat: 12.9756, lng: 77.6066 });
  expect(typeof body.address).toBe('string');
  expect(api.called('POST /payments/mock-pay')[0]!.body).toEqual({ orderId: 'order_mock_1' });
});

test('an active booking redirects to it', async () => {
  mockApi(base({ 'GET /bookings': [{ id: 'bkg_9', state: 'assigned' }] }));
  renderApp(<BookScreen />, { extraRoutes: { '/booking/:id': <p>live booking</p> } });
  await waitFor(() => expect(screen.getByText('live booking')).toBeInTheDocument());
});
