import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mockApi, renderApp } from '../../../packages/web-kit/test/utils.tsx';
import { DriverDetailScreen } from '../src/screens/DriverDetailScreen.tsx';
import { DriversScreen } from '../src/screens/DriversScreen.tsx';

beforeEach(() => {
  (URL as any).createObjectURL = vi.fn(() => 'blob:doc');
  (URL as any).revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

const row = (o: object = {}) => ({ id: 'd1', name: 'Ravi K.', email: 'r@x.com', phone: '+91980', status: 'active', approvalStatus: 'pending_approval', online: 0, dropouts: 0, resubmitted: 1, ...o });

test('tabs filter by status and mark re-submissions', async () => {
  const api = mockApi({ 'GET /admin/drivers': [row()] });
  renderApp(<DriversScreen />);
  expect(await screen.findByText('Ravi K.')).toBeInTheDocument();
  expect(screen.getByText(/re-submitted/i)).toBeInTheDocument();
  expect(api.calls[0]!.url.searchParams.get('status')).toBe('pending_approval');
  await userEvent.click(screen.getByRole('button', { name: /^approved$/i }));
  await waitFor(() => expect(api.calls.at(-1)!.url.searchParams.get('status')).toBe('approved'));
});

const detail = { user: { id: 'd1', name: 'Ravi K.', email: 'r@x.com', phone: '+91980', status: 'active' }, profile: { licenceNo: 'KA01', transmissions: ['manual'], approvalStatus: 'pending_approval', rejectReason: null, online: false, documents: ['photo', 'licence', 'aadhaar'], dropouts: 2, resubmitted: true }, documents: [{ id: 'doc_1', kind: 'photo', mime: 'image/jpeg' }, { id: 'doc_2', kind: 'aadhaar', mime: 'image/jpeg' }] };

test('reject requires a reason', async () => {
  const api = mockApi({ 'GET /admin/drivers/d1': detail, 'GET /admin/documents/doc_1': {}, 'GET /admin/documents/doc_2': {}, 'POST /admin/drivers/d1/reject': { ok: true } });
  renderApp(<DriverDetailScreen />, { path: '/drivers/:id', route: '/drivers/d1' });
  await userEvent.click(await screen.findByRole('button', { name: /^reject$/i }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: /^reject$/i })).toBeDisabled();
  await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Blurry licence');
  await userEvent.click(within(dialog).getByRole('button', { name: /^reject$/i }));
  await waitFor(() => expect(api.called('POST /admin/drivers/d1/reject')[0]!.body).toEqual({ reason: 'Blurry licence' }));
});

test('documents are loaded as blobs into object URLs', async () => {
  const api = mockApi({ 'GET /admin/drivers/d1': detail, 'GET /admin/documents/doc_1': {}, 'GET /admin/documents/doc_2': {} });
  renderApp(<DriverDetailScreen />, { path: '/drivers/:id', route: '/drivers/d1' });
  await waitFor(() => expect(api.called('GET /admin/documents/doc_1')).toHaveLength(1));
  expect(await screen.findAllByRole('img')).toHaveLength(2);
  expect(screen.getByText(/dropouts/i)).toBeInTheDocument();
});

test('approve posts', async () => {
  const api = mockApi({ 'GET /admin/drivers/d1': detail, 'GET /admin/documents/doc_1': {}, 'GET /admin/documents/doc_2': {}, 'POST /admin/drivers/d1/approve': { ok: true } });
  renderApp(<DriverDetailScreen />, { path: '/drivers/:id', route: '/drivers/d1' });
  await userEvent.click(await screen.findByRole('button', { name: /^approve$/i }));
  await waitFor(() => expect(api.called('POST /admin/drivers/d1/approve')).toHaveLength(1));
});
