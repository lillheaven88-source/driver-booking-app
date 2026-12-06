import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AuthProvider, RequireAuth } from '../src/auth.tsx';
import { LoginScreen } from '../src/LoginScreen.tsx';
import { VerifyPhoneScreen } from '../src/VerifyPhoneScreen.tsx';
import { mockApi, renderApp, Reply } from './utils.tsx';

afterEach(() => vi.unstubAllGlobals());

const cfg = (devTools: boolean) => ({ googleClientId: null, devTools, paymentsMode: 'mock', razorpayKeyId: null });
const user = (o: object = {}) => ({ id: 'cus_1', role: 'customer', name: 'Priya', email: 'p@x.com', phone: null, phoneVerified: false, status: 'active', ...o });

function app(role: 'customer' | 'driver' | 'admin', needPhone = true) {
  return {
    ui: (
      <AuthProvider role={role}>
        <RequireAuth needPhone={needPhone}>
          <p>secret home</p>
        </RequireAuth>
      </AuthProvider>
    ),
    extraRoutes: {
      '/login': <AuthProvider role={role}><p>login page</p></AuthProvider>,
      '/verify-phone': <AuthProvider role={role}><p>verify page</p></AuthProvider>,
    },
  };
}

describe('auth', () => {
  test('no session redirects to /login', async () => {
    mockApi({ 'GET /me': new Reply(401, { code: 'unauthorized' }) });
    const a = app('customer');
    renderApp(a.ui, { extraRoutes: a.extraRoutes });
    expect(await screen.findByText('login page')).toBeInTheDocument();
  });

  test('unverified phone redirects to /verify-phone when needed', async () => {
    mockApi({ 'GET /me': { user: user() } });
    const a = app('customer');
    renderApp(a.ui, { extraRoutes: a.extraRoutes });
    expect(await screen.findByText('verify page')).toBeInTheDocument();
  });

  test('verified user sees the page', async () => {
    mockApi({ 'GET /me': { user: user({ phoneVerified: true }) } });
    const a = app('customer');
    renderApp(a.ui, { extraRoutes: a.extraRoutes });
    expect(await screen.findByText('secret home')).toBeInTheDocument();
  });

  test('wrong role sees a message instead of the page', async () => {
    mockApi({ 'GET /me': { user: user({ role: 'driver', phoneVerified: true }) } });
    const a = app('customer');
    renderApp(a.ui, { extraRoutes: a.extraRoutes });
    expect(await screen.findByText(/registered as a driver/i)).toBeInTheDocument();
  });
});

describe('login screen', () => {
  test('dev login hidden when devTools is false', async () => {
    mockApi({ 'GET /me': new Reply(401, {}), 'GET /config/public': cfg(false) });
    renderApp(<AuthProvider role="customer"><LoginScreen /></AuthProvider>);
    await waitFor(() => expect(screen.queryByText(/loading/i)).not.toBeInTheDocument());
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
  });

  test('admin dev login sends role admin', async () => {
    const api = mockApi({
      'GET /me': new Reply(401, {}),
      'GET /config/public': cfg(true),
      'POST /auth/dev-login': { token: 't', user: user({ role: 'admin' }) },
    });
    renderApp(<AuthProvider role="admin"><LoginScreen /></AuthProvider>, { extraRoutes: { '/home': <p>x</p> } });
    await userEvent.type(await screen.findByLabelText(/email/i), 'ops@x.com');
    await userEvent.click(screen.getByRole('button', { name: /developer login/i }));
    await waitFor(() => expect(api.called('POST /auth/dev-login')).toHaveLength(1));
    expect(api.called('POST /auth/dev-login')[0]!.body).toEqual({ email: 'ops@x.com', role: 'admin' });
  });
});

describe('verify phone', () => {
  test('send then verify; resend waits 60 s; errors shown', async () => {
    const api = mockApi({
      'GET /me': { user: user() },
      'POST /me/phone/send': { ok: true },
      'POST /me/phone/verify': (b: any) => (b.code === '123456' ? { ok: true } : new Reply(400, { code: 'wrong_code' })),
    });
    renderApp(<AuthProvider role="customer"><VerifyPhoneScreen /></AuthProvider>, { extraRoutes: { '/': <p>x</p> } });
    await userEvent.type(await screen.findByLabelText(/mobile number/i), '9876543210');
    await userEvent.click(screen.getByRole('button', { name: /send code/i }));
    await waitFor(() => expect(api.called('POST /me/phone/send')[0]!.body).toEqual({ phone: '+919876543210' }));
    expect(await screen.findByText(/resend in 60 s/i)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/6-digit code/i), '000000');
    await userEvent.click(screen.getByRole('button', { name: /verify/i }));
    expect(await screen.findByText(/isn't right/i)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/6-digit code/i));
    await userEvent.type(screen.getByLabelText(/6-digit code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /verify/i }));
    await waitFor(() => expect(api.called('POST /me/phone/verify')).toHaveLength(2));
  });

  test('test mode shows the code on the page', async () => {
    mockApi({ 'GET /me': { user: user() }, 'POST /me/phone/send': { ok: true, testCode: '482913' } });
    renderApp(<AuthProvider role="customer"><VerifyPhoneScreen /></AuthProvider>, { extraRoutes: { '/': <p>x</p> } });
    await userEvent.type(await screen.findByLabelText(/mobile number/i), '9876543210');
    await userEvent.click(screen.getByRole('button', { name: /send code/i }));
    expect(await screen.findByText(/test mode: your code is 482913/i)).toBeInTheDocument();
  });

  test('no code shown when the server does not send one', async () => {
    mockApi({ 'GET /me': { user: user() }, 'POST /me/phone/send': { ok: true } });
    renderApp(<AuthProvider role="customer"><VerifyPhoneScreen /></AuthProvider>, { extraRoutes: { '/': <p>x</p> } });
    await userEvent.type(await screen.findByLabelText(/mobile number/i), '9876543210');
    await userEvent.click(screen.getByRole('button', { name: /send code/i }));
    await screen.findByLabelText(/6-digit code/i);
    expect(screen.queryByText(/test mode/i)).not.toBeInTheDocument();
  });
});
