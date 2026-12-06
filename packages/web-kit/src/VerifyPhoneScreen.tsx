import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router';
import { api, errorMessage } from './api.ts';
import { useAuth } from './auth.tsx';

const RESEND_SECONDS = 60;

export function VerifyPhoneScreen() {
  const { t } = useTranslation();
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [testCode, setTestCode] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  if (user?.phoneVerified) return <Navigate to="/" replace />;

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    const phone = `+91${digits.replace(/\D/g, '')}`;
    try {
      const res = await api<{ ok: true; testCode?: string }>('/me/phone/send', { method: 'POST', body: { phone } });
      setTestCode(res.testCode ?? null);
      setSentTo(phone);
      setWait(RESEND_SECONDS);
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/me/phone/verify', { method: 'POST', body: { code } });
      await refresh();
      nav('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <main className="app-main" style={{ justifyContent: 'center' }}>
        <h1>{t('common.verifyPhoneTitle')}</h1>
        <p className="muted">{t('common.verifyPhoneHint')}</p>
        {!sentTo ? (
          <form className="stack" onSubmit={send}>
            <div className="field">
              <label htmlFor="phone">{t('common.phone')}</label>
              <div className="row" style={{ gap: 8 }}>
                <span className="card" style={{ padding: '10px 12px' }}>+91</span>
                <input id="phone" className="input" inputMode="numeric" autoComplete="tel-national" maxLength={10}
                  value={digits} onChange={(e) => setDigits(e.target.value.replace(/\D/g, ''))} required />
              </div>
            </div>
            <button className="btn btn-accent" disabled={busy || digits.length !== 10}>{t('common.sendCode')}</button>
          </form>
        ) : (
          <form className="stack" onSubmit={verify}>
            <p className="muted">{sentTo}</p>
            {testCode && <p className="card" role="status">{t('common.testCode', { code: testCode })}</p>}
            <div className="field">
              <label htmlFor="code">{t('common.code')}</label>
              <input id="code" className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />
            </div>
            <button className="btn btn-accent" disabled={busy || code.length !== 6}>{t('common.verify')}</button>
            <button type="button" className="btn btn-ghost" disabled={wait > 0 || busy} onClick={() => void send()}>
              {wait > 0 ? t('common.resendIn', { seconds: wait }) : t('common.resend')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => { setSentTo(null); setCode(''); }}>
              {t('common.changeNumber')}
            </button>
          </form>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
      </main>
    </div>
  );
}
