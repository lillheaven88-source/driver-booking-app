import { api, ConfirmDialog, errorMessage, ErrorNote, Spinner } from '@dilber/web-kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { DocViewer } from '../components/DocViewer.tsx';

type Detail = {
  user: { id: string; name: string; email: string; phone: string | null; status: 'active' | 'suspended' };
  profile: { licenceNo: string | null; transmissions: string[]; approvalStatus: string; rejectReason: string | null; online: boolean; dropouts: number; resubmitted: boolean };
  documents: { id: string; kind: 'photo' | 'licence' | 'aadhaar'; mime: string }[];
};

const DOC_LABEL = { photo: 'admin.docPhoto', licence: 'admin.docLicence', aadhaar: 'admin.docAadhaar' } as const;

export function DriverDetailScreen() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'driver', id], queryFn: () => api<Detail>(`/admin/drivers/${id}`) });
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorNote message={errorMessage(q.error, t)} />;
  const { user, profile, documents } = q.data;

  const run = async (action: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/drivers/${id}/${action}`, { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['admin'] });
      setRejecting(false);
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="row" style={{ justifyContent: 'flex-start', gap: 12 }}>
        <h1 style={{ margin: 0 }}>{user.name}</h1>
        <span className="pill">{profile.approvalStatus}</span>
        {profile.resubmitted && <span className="pill" style={{ background: '#fde9c7' }}>{t('admin.resubmitted')}</span>}
        {user.status === 'suspended' && <span className="pill pill-cancelled">suspended</span>}
      </div>
      <div className="grid2" style={{ marginTop: 14 }}>
        <div className="card stack" style={{ gap: 6 }}>
          <div className="row"><span>{t('admin.phone')}</span><b>{user.phone ?? '—'}</b></div>
          <div className="row"><span>Email</span><b>{user.email}</b></div>
          <div className="row"><span>{t('admin.licence')}</span><b>{profile.licenceNo ?? '—'}</b></div>
          <div className="row"><span>{t('admin.gearbox')}</span><b>{profile.transmissions.join(', ') || '—'}</b></div>
          <div className="row"><span>{t('admin.dropouts')}</span><b>{profile.dropouts}</b></div>
          {profile.rejectReason && <div className="alert">{profile.rejectReason}</div>}
        </div>
        <div className="card stack" style={{ gap: 8 }}>
          <h3 className="lbl">{t('admin.actions')}</h3>
          {profile.approvalStatus !== 'approved' && <button className="btn btn-accent" disabled={busy} onClick={() => void run('approve')}>{t('admin.approve')}</button>}
          {profile.approvalStatus !== 'rejected' && <button className="btn btn-ghost" disabled={busy} onClick={() => setRejecting(true)}>{t('admin.reject')}</button>}
          {user.status === 'active'
            ? <button className="btn btn-danger" disabled={busy} onClick={() => void run('suspend')}>{t('admin.suspend')}</button>
            : <button className="btn btn-ghost" disabled={busy} onClick={() => void run('unsuspend')}>{t('admin.unsuspend')}</button>}
          <ErrorNote message={error} />
        </div>
      </div>
      <h3 className="lbl" style={{ marginTop: 18 }}>{t('admin.documents')}</h3>
      <div className="docs">
        {documents.map((d) => <DocViewer key={d.id} docId={d.id} label={t(DOC_LABEL[d.kind])} />)}
      </div>
      <ConfirmDialog
        open={rejecting}
        title={t('admin.reject')}
        body={
          <div className="field" style={{ color: 'var(--ink)' }}>
            <label htmlFor="reject-reason">{t('admin.rejectReason')}</label>
            <textarea id="reject-reason" className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        }
        confirmLabel={t('admin.reject')}
        danger
        busy={busy || !reason.trim()}
        onConfirm={() => void run('reject', { reason: reason.trim() })}
        onCancel={() => setRejecting(false)}
      />
    </>
  );
}
