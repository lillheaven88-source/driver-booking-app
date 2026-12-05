import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { mockApi, renderApp, Reply } from '../../../packages/web-kit/test/utils.tsx';
import { PayoutsScreen } from '../src/screens/PayoutsScreen.tsx';
import { SettingsScreen } from '../src/screens/SettingsScreen.tsx';
import { UnpaidScreen } from '../src/screens/UnpaidScreen.tsx';

afterEach(() => vi.unstubAllGlobals());

test('payout dialog defaults to owed and posts paise', async () => {
  const api = mockApi({
    'GET /admin/payouts': [{ driverId: 'd1', name: 'Ravi K.', phone: '+91980', periodEarnedPaise: 32000, earnedPaise: 32000, paidPaise: 0, owedPaise: 32000 }],
    'POST /admin/payouts': { earnedPaise: 32000, paidPaise: 32000, owedPaise: 0 },
  });
  renderApp(<PayoutsScreen />);
  await userEvent.click(await screen.findByRole('button', { name: /record payout/i }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByLabelText(/amount/i)).toHaveValue('320.00');
  await userEvent.type(within(dialog).getByLabelText(/note/i), 'UPI 123');
  await userEvent.click(within(dialog).getByRole('button', { name: /record ₹320/i }));
  await waitFor(() => expect(api.called('POST /admin/payouts')[0]!.body).toEqual({ driverId: 'd1', amountPaise: 32000, note: 'UPI 123' }));
});

const settings = { hourlyRatePaise: 20000, nightSurchargePerHourPaise: 5000, nightStartHour: 22, nightEndHour: 6, minHours: 2, commissionPct: 20, matchRadiiKm: [3, 5, 8], matchBatchSize: 5, offerWindowSec: 30, matchTimeoutSec: 120, locationStaleSec: 120, dropoutStaleSec: 300, autoEndExtraHours: 4, upfrontStartOffsetMin: 30 };

test('settings send only changed fields in API units', async () => {
  const api = mockApi({ 'GET /admin/settings': settings, 'PATCH /admin/settings': { ...settings, hourlyRatePaise: 25000 } });
  renderApp(<SettingsScreen />);
  const rate = await screen.findByLabelText(/hourly rate/i);
  await userEvent.clear(rate);
  await userEvent.type(rate, '250');
  await userEvent.click(screen.getByRole('button', { name: /save/i }));
  await waitFor(() => expect(api.called('PATCH /admin/settings')[0]!.body).toEqual({ hourlyRatePaise: 25000 }));
  expect(await screen.findByText(/settings saved/i)).toBeInTheDocument();
});

test('settings show API validation errors', async () => {
  mockApi({ 'GET /admin/settings': settings, 'PATCH /admin/settings': new Reply(400, { code: 'validation', issues: [{ path: ['commissionPct'], message: 'Too big' }] }) });
  renderApp(<SettingsScreen />);
  const c = await screen.findByLabelText(/commission/i);
  await userEvent.clear(c);
  await userEvent.type(c, '150');
  await userEvent.click(screen.getByRole('button', { name: /save/i }));
  expect(await screen.findByText('Too big')).toBeInTheDocument();
});

test('unpaid extras list', async () => {
  mockApi({ 'GET /admin/unpaid-extra': [{ id: 'b4', state: 'awaiting_payment', customer: { name: 'Karthik P.', phone: '+91' }, driver: { name: 'Ravi' }, pickup: { address: 'Whitefield' }, extraDuePaise: 15000, endedAt: Date.UTC(2026, 11, 5, 8) }] });
  renderApp(<UnpaidScreen />);
  expect(await screen.findByText('Karthik P.')).toBeInTheDocument();
  expect(screen.getByText('₹150')).toBeInTheDocument();
});
