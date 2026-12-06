import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { mockApi, renderApp } from '../../../packages/web-kit/test/utils.tsx';
import { targetSize } from '../src/image.ts';
import { OnboardingScreen } from '../src/screens/OnboardingScreen.tsx';

vi.mock('../src/image.ts', async (orig) => ({ ...(await orig<object>()), downscaleImage: async (f: File) => f }));
afterEach(() => vi.unstubAllGlobals());

const profile = (o: object = {}) => ({ licenceNo: null, transmissions: [], approvalStatus: 'incomplete', rejectReason: null, online: false, documents: [], dropouts: 0, resubmitted: false, ...o });

test('incomplete shows checklist with uploaded items ticked', async () => {
  mockApi({ 'GET /driver/profile': profile({ documents: ['photo'] }) });
  renderApp(<OnboardingScreen />);
  expect(await screen.findByText(/become a driven on demand driver/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /replace your photo/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /upload driving licence/i })).toBeInTheDocument();
});

test('saving details sends licence and gearbox', async () => {
  const api = mockApi({ 'GET /driver/profile': profile(), 'PUT /driver/profile': profile({ licenceNo: 'KA0120200001234', transmissions: ['manual'] }) });
  renderApp(<OnboardingScreen />);
  await userEvent.type(await screen.findByLabelText(/licence number/i), 'KA0120200001234');
  await userEvent.click(screen.getByRole('checkbox', { name: /manual/i }));
  await userEvent.click(screen.getByRole('button', { name: /save details/i }));
  await waitFor(() => expect(api.called('PUT /driver/profile')[0]!.body).toEqual({ licenceNo: 'KA0120200001234', transmissions: ['manual'] }));
});

test('uploading a document posts form data', async () => {
  const api = mockApi({ 'GET /driver/profile': profile(), 'POST /driver/documents/aadhaar': profile({ documents: ['aadhaar'] }) });
  renderApp(<OnboardingScreen />);
  const input = await screen.findByLabelText(/aadhaar card/i, { selector: 'input' });
  await userEvent.upload(input, new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
  await waitFor(() => expect(api.called('POST /driver/documents/aadhaar')).toHaveLength(1));
  expect(api.called('POST /driver/documents/aadhaar')[0]!.body).toBeInstanceOf(FormData);
});

test('rejected shows reason and resubmit hint', async () => {
  mockApi({ 'GET /driver/profile': profile({ approvalStatus: 'rejected', rejectReason: 'Blurry licence', licenceNo: 'X', transmissions: ['manual'], documents: ['photo', 'licence', 'aadhaar'] }) });
  renderApp(<OnboardingScreen />);
  expect(await screen.findByText(/reason: blurry licence/i)).toBeInTheDocument();
  expect(screen.getByText(/fix and resubmit/i)).toBeInTheDocument();
});

test('pending approval shows review text', async () => {
  mockApi({ 'GET /driver/profile': profile({ approvalStatus: 'pending_approval', licenceNo: 'X', transmissions: ['manual'], documents: ['photo', 'licence', 'aadhaar'] }) });
  renderApp(<OnboardingScreen />);
  expect(await screen.findByText(/reviewing your documents/i)).toBeInTheDocument();
});

test('targetSize scales the long side to the max', () => {
  expect(targetSize(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
  expect(targetSize(3000, 4000, 1600)).toEqual({ w: 1200, h: 1600 });
  expect(targetSize(800, 600, 1600)).toEqual({ w: 800, h: 600 });
});
