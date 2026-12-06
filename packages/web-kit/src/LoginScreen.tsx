import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { errorMessage } from './api.ts';
import { useAuth } from './auth.tsx';
import { APP_NAME } from './brand.ts';
import { usePublicConfig } from './config.ts';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void;
          renderButton(el: HTMLElement, o: Record<string, unknown>): void;
        };
      };
    };
  }
}

let gisPromise: Promise<void> | null = null;
function loadGoogleScript(): Promise<void> {
  gisPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('gis'));
    document.head.appendChild(s);
  });
  return gisPromise;
}

export function LoginScreen({ title = APP_NAME, subtitle }: { title?: string; subtitle?: string }) {
  const { t } = useTranslation();
  const { user, loginWithGoogle, devLogin } = useAuth();
  const cfg = usePublicConfig();
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const googleDiv = useRef<HTMLDivElement>(null);

  const clientId = cfg.data?.googleClientId;
  useEffect(() => {
    if (!clientId || !googleDiv.current) return;
    let alive = true;
    loadGoogleScript()
      .then(() => {
        if (!alive || !window.google || !googleDiv.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (r) => {
            setError(null);
            loginWithGoogle(r.credential)
              .then(() => nav(from, { replace: true }))
              .catch((e) => setError(errorMessage(e, t)));
          },
        });
        window.google.accounts.id.renderButton(googleDiv.current, { theme: 'outline', size: 'large', shape: 'pill', width: 300 });
      })
      .catch(() => setError(t('errors.network')));
    return () => {
      alive = false;
    };
  }, [clientId, loginWithGoogle, nav, from, t]);

  if (user) return <Navigate to={from} replace />;

  const onDev = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await devLogin(email.trim());
      nav(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <main className="app-main" style={{ justifyContent: 'center', gap: 20 }}>
        <div className="login-hero">
          <h1 className="wordmark">{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {cfg.isPending && <div className="spinner" aria-label={t('common.loading')} />}
        {clientId && <div ref={googleDiv} style={{ display: 'flex', justifyContent: 'center' }} />}
        {cfg.data?.devTools && (
          <form className="card stack" onSubmit={onDev}>
            <div className="field">
              <label htmlFor="dev-email">{t('common.email')}</label>
              <input id="dev-email" className="input" type="email" autoComplete="email" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <button className="btn btn-accent" disabled={busy || !email.trim()}>{t('common.devLogin')}</button>
            <span className="muted" style={{ fontSize: 12 }}>{t('common.devLoginHint')}</span>
          </form>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
      </main>
    </div>
  );
}
