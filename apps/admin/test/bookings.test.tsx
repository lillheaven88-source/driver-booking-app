import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { mockApi, renderApp } from '../../../packages/web-kit/test/utils.tsx';
import { BookingDetailScreen } from '../src/screens/BookingDetailScreen.tsx';
import { BookingsScreen } from '../src/screens/BookingsScreen.tsx';

afterEach(() => vi.unstubAllGlobals());

const H = 3600_000;
const T0 = Date.UTC(2026, 11, 5, 6, 30);
const pricing = { hourlyRatePaise: 20000, nightSurchargePerHourPaise: 5000, nightStartHour: 22, nightEndHour: 6, minHours: 2, commissionPct: 20 };
const bk = (o: object = {}) => ({ id: 'b1', state: 'requested', customer: { name: 'Priya S.', phone: '+91987' }, driver: null, car: { make: 'Maruti', model: 'Swift', regNo: 'KA01', transmission: 'manual' }, pickup: { lat: 1, lng: 2, address: 'MG Road' }, hoursBooked: 2, otp: '4827', upfrontPaise: 40000, finalPaise: null, extraDuePaise: 0, startedAt: null, endedAt: null, createdAt: T0, pricing, ...o });
const detail = (b: object, extra: object = {}) => ({ booking: bk(b), events: [{ state: 'requested', actorId: null, note: null, at: T0 }, { state: 'assigned', actorId: 'd1', note: null, at: T0 + 60_000 }], offers: [], payments: [], refunds: [], ...extra });

function showDetail(d: object, routes: object = {}) {
  const api = mockApi({ 'GET /admin/bookings/b1': d, ...routes });
  renderApp(<BookingDetailScreen />, { path: '/bookings/:id', route: '/bookings/b1' });
  return api;
}

describe('bookings list', () => {
  test('filters build the query string', async () => {
    const api = mockApi({ 'GET /admin/bookings': [bk()] });
    renderApp(<BookingsScreen />);
    expect(await screen.findByText('Priya S.')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/state/i), 'completed');
    await waitFor(() => expect(api.calls.at(-1)!.url.searchParams.get('state')).toBe('completed'));
  });
});

describe('booking detail', () => {
  test('timeline and only the actions valid for the state', async () => {
    showDetail(detail({ state: 'assigned' }));
    expect(await screen.findByText('MG Road')).toBeInTheDocument();
    expect(screen.getAllByText(/driver coming/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /cancel & refund/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /requeue/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /waive/i })).not.toBeInTheDocument();
  });

  test('waive confirms with the amount and posts', async () => {
    const api = showDetail(detail({ state: 'awaiting_payment', startedAt: T0, endedAt: T0 + 3 * H, finalPaise: 60000, extraDuePaise: 20000 }), { 'POST /admin/bookings/b1/waive-extra': bk({ state: 'completed' }) });
    await userEvent.click(await screen.findByRole('button', { name: /waive extra/i }));
    const dialog = screen.getByRole('dialog', { name: /waive ₹200\?/i });
    await userEvent.click(within(dialog).getByRole('button', { name: /waive extra/i }));
    await waitFor(() => expect(api.called('POST /admin/bookings/b1/waive-extra')).toHaveLength(1));
  });

  test('adjust end time previews the new extra', async () => {
    const api = showDetail(detail({ state: 'awaiting_payment', startedAt: T0, endedAt: T0 + 3 * H, finalPaise: 60000, extraDuePaise: 20000 }), { 'POST /admin/bookings/b1/adjust-end': bk({ state: 'awaiting_payment' }) });
    await userEvent.click(await screen.findByRole('button', { name: /adjust end time/i }));
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByLabelText(/new end time/i);
    await userEvent.clear(input);
    await userEvent.type(input, '2026-12-05T14:30'); // IST = start + 2.5 h
    expect(within(dialog).getByText(/new extra due: ₹100/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /adjust end time/i }));
    await waitFor(() => expect(api.called('POST /admin/bookings/b1/adjust-end')[0]!.body).toEqual({ endedAt: T0 + 2.5 * H }));
  });

  test('retry refund shows only for failed refunds', async () => {
    const api = showDetail(detail({ state: 'cancelled' }, { refunds: [{ id: 'rfd_1', refundId: 'failed', amountPaise: 40000, status: 'failed', createdAt: T0 }] }), {
      'POST /admin/refunds/rfd_1/retry': { id: 'rfd_1', refundId: 'rfnd_1' },
    });
    await userEvent.click(await screen.findByRole('button', { name: /retry refund/i }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /retry refund/i }));
    await waitFor(() => expect(api.called('POST /admin/refunds/rfd_1/retry')).toHaveLength(1));
  });
});

test('a failed money action shows the error inside the dialog', async () => {
  showDetail(detail({ state: 'awaiting_payment', startedAt: T0, endedAt: T0 + 3 * H, finalPaise: 60000, extraDuePaise: 20000 }), {
    'POST /admin/bookings/b1/waive-extra': new (await import('../../../packages/web-kit/test/utils.tsx')).Reply(409, { code: 'invalid_state' }),
  });
  await userEvent.click(await screen.findByRole('button', { name: /waive extra/i }));
  const dialog = screen.getByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: /waive extra/i }));
  expect(await within(dialog).findByText(/isn't possible right now/i)).toBeInTheDocument();
});
