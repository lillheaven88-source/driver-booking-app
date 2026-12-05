import { api, errorMessage, ErrorNote, Spinner } from '@dilber/web-kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';
import { DocUpload } from '../components/DocUpload.tsx';
import type { DriverProfile } from '../types.ts';

export function OnboardingScreen() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['driver', 'profile'], queryFn: () => api<DriverProfile>('/driver/profile') });
  const [licenceNo, setLicenceNo] = useState('');
  const [trans, setTrans] = useState<('manual' | 'automatic')[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (q.data) {
      setLicenceNo(q.data.licenceNo ?? '');
      setTrans(q.data.transmissions);
    }
  }, [q.data]);

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorNote message={errorMessage(q.error, t)} />;
  const p = q.data;
  if (p.approvalStatus === 'approved') return <Navigate to="/" replace />;
  const update = (np: DriverProfile) => qc.setQueryData(['driver', 'profile'], np);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      update(await api<DriverProfile>('/driver/profile', { method: 'PUT', body: { licenceNo: licenceNo.trim(), transmissions: trans } }));
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
  };
  const toggle = (v: 'manual' | 'automatic') => setTrans((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));

  return (
    <>
      <h1>{t('driver.onboardingTitle')}</h1>
      {p.approvalStatus === 'pending_approval' && (
        <div className="card" style={{ background: 'var(--sand)' }}>
          <b>{t('driver.pending')}</b>
          <p className="muted" style={{ margin: '4px 0 0' }}>{t('driver.pendingHint')}</p>
        </div>
      )}
      {p.approvalStatus === 'rejected' && (
        <div className="alert">
          <b>{t('driver.rejected')}</b>
          <p style={{ margin: '4px 0' }}>{t('driver.rejectedReason', { reason: p.rejectReason ?? '' })}</p>
          <span>{t('driver.fixResubmit')}</span>
        </div>
      )}
      {p.approvalStatus === 'incomplete' && <p className="muted">{t('driver.onboardingHint')}</p>}

      <form className="card stack" onSubmit={save}>
        <div className="field">
          <label htmlFor="licence">{t('driver.licenceNo')}</label>
          <input id="licence" className="input" required minLength={5} value={licenceNo} onChange={(e) => setLicenceNo(e.target.value)} autoCapitalize="characters" />
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="lbl">{t('driver.canDrive')}</legend>
          {(['manual', 'automatic'] as const).map((v) => (
            <label key={v} style={{ marginRight: 16 }}>
              <input type="checkbox" checked={trans.includes(v)} onChange={() => toggle(v)} /> {t(`customer.${v}`)}
            </label>
          ))}
        </fieldset>
        <button className="btn btn-ghost" disabled={saving || trans.length === 0 || licenceNo.trim().length < 5}>{t('driver.saveDetails')}</button>
      </form>

      <DocUpload kind="photo" label={t('driver.docPhoto')} done={p.documents.includes('photo')} onUploaded={update} />
      <DocUpload kind="licence" label={t('driver.docLicence')} done={p.documents.includes('licence')} onUploaded={update} />
      <DocUpload kind="aadhaar" label={t('driver.docAadhaar')} done={p.documents.includes('aadhaar')} onUploaded={update} />
      <ErrorNote message={error} />
    </>
  );
}
