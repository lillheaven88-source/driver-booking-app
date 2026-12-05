import { finalPrice } from '@dilber/shared';
import { api, ConfirmDialog, errorMessage, ErrorNote, formatIstDateTime, formatRupees, Spinner, StatusPill } from '@dilber/web-kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Timeline } from '../components/Timeline.tsx';
import { fromIstInput, toIstInput } from '../ist.ts';
import type { BookingDetail } from '../types.ts';

type Action = 'cancel' | 'requeue' | 'adjust' | 'waive' | { retry: string; amountPaise: number } | null;

export function BookingDetailScreen() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'booking', id], queryFn: () => api<BookingDetail>(`/admin/bookings/${id}`) });
  const [action, setActionRaw] = useState<Action>(null);
  const [endInput, setEndInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setAction = (a: Action) => {
    setError(null);
    setActionRaw(a);
  };

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorNote message={errorMessage(q.error, t)} />;
  const { booking: b, events, offers, payments, refunds } = q.data;

  const run = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(path, { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['admin'] });
      setAction(null);
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  const can = {
    cancel: ['pending_payment', 'requested', 'assigned', 'arriving'].includes(b.state),
    requeue: ['assigned', 'arriving'].includes(b.state),
    money: b.state === 'awaiting_payment',
  };
  const newEnd = fromIstInput(endInput);
  const validEnd = b.startedAt != null && b.endedAt != null && newEnd >= b.startedAt && newEnd <= b.endedAt;
  const newExtra = validEnd ? Math.max(0, finalPrice(b.hoursBooked, b.startedAt!, newEnd, b.pricing).totalPaise - b.upfrontPaise) : null;

  return (
    <>
      <div className="row" style={{ justifyContent: 'flex-start', gap: 12 }}>
        <h1 style={{ margin: 0 }}>{b.customer?.name}</h1>
        <StatusPill state={b.state} />
      </div>
      <p className="muted">{b.id} · {formatIstDateTime(b.createdAt)}</p>
      <div className="grid2">
        <div className="card stack" style={{ gap: 6 }}>
          <div className="row"><span>{t('admin.pickup')}</span><b>{b.pickup.address}</b></div>
          <div className="row"><span>{t('admin.customer')}</span><b>{b.customer?.name} · {b.customer?.phone}</b></div>
          <div className="row"><span>{t('admin.driver')}</span><b>{b.driver ? `${b.driver.name} · ${b.driver.phone ?? ''}` : '—'}</b></div>
          {b.car && <div className="row"><span>Car</span><b>{b.car.make} {b.car.model} · {b.car.regNo} · {b.car.transmission}</b></div>}
          <div className="row"><span>{t('admin.hours')}</span><b>{b.hoursBooked}</b></div>
          <div className="row"><span>OTP</span><b>{b.otp}</b></div>
          <div className="row"><span>Upfront</span><b>{formatRupees(b.upfrontPaise)}</b></div>
          {b.finalPaise != null && <div className="row"><span>Final</span><b>{formatRupees(b.finalPaise)}</b></div>}
          {b.extraDuePaise > 0 && <div className="row"><span>{t('admin.extraDue')}</span><b style={{ color: 'var(--terracotta)' }}>{formatRupees(b.extraDuePaise)}</b></div>}
        </div>
        <div className="card">
          <h3 className="lbl">{t('admin.actions')}</h3>
          <div className="stack" style={{ gap: 8 }}>
            {can.cancel && <button className="btn btn-danger" onClick={() => setAction('cancel')}>{t('admin.cancelRefund')}</button>}
            {can.requeue && <button className="btn btn-ghost" onClick={() => setAction('requeue')}>{t('admin.requeue')}</button>}
            {can.money && (
              <>
                <button className="btn btn-ghost" onClick={() => { setEndInput(toIstInput(b.endedAt!)); setAction('adjust'); }}>{t('admin.adjustEnd')}</button>
                <button className="btn btn-ghost" onClick={() => setAction('waive')}>{t('admin.waive')}</button>
              </>
            )}
            {refunds.filter((r) => r.status === 'failed').map((r) => (
              <button key={r.id} className="btn btn-accent" onClick={() => setAction({ retry: r.id, amountPaise: r.amountPaise })}>{t('admin.retryRefund')} · {formatRupees(r.amountPaise)}</button>
            ))}
          </div>
          <ErrorNote message={error} />
        </div>
      </div>
      <div className="grid2" style={{ marginTop: 16 }}>
        <div className="card"><h3 className="lbl">{t('admin.timeline')}</h3><Timeline events={events} /></div>
        <div className="card stack">
          <div>
            <h3 className="lbl">{t('admin.payments')}</h3>
            {payments.map((p) => <div key={p.orderId} className="row" style={{ fontSize: 14 }}><span>{p.kind} · {p.status}</span><b>{formatRupees(p.amountPaise)}</b></div>)}
          </div>
          <div>
            <h3 className="lbl">{t('admin.refunds')}</h3>
            {refunds.map((r) => <div key={r.id} className="row" style={{ fontSize: 14 }}><span className={`pill ${r.status === 'failed' ? 'pill-cancelled' : ''}`}>{r.status}</span><b>{formatRupees(r.amountPaise)}</b></div>)}
          </div>
          <div>
            <h3 className="lbl">{t('admin.offers')}</h3>
            {offers.map((o, i) => <div key={i} className="muted" style={{ fontSize: 13 }}>R{o.round} · {o.driverId} · {o.status}</div>)}
          </div>
        </div>
      </div>

      <ConfirmDialog open={action === 'cancel'} title={t('admin.cancelRefundTitle', { amount: formatRupees(b.upfrontPaise) })} body={t('admin.cancelRefundBody')} confirmLabel={t('admin.cancelRefund')} danger busy={busy} error={error}
        onConfirm={() => void run(`/admin/bookings/${id}/cancel`)} onCancel={() => setAction(null)} />
      <ConfirmDialog open={action === 'requeue'} title={t('admin.requeueTitle')} body={t('admin.requeueBody')} confirmLabel={t('admin.requeue')} busy={busy} error={error}
        onConfirm={() => void run(`/admin/bookings/${id}/requeue`)} onCancel={() => setAction(null)} />
      <ConfirmDialog open={action === 'waive'} title={t('admin.waiveTitle', { amount: formatRupees(b.extraDuePaise) })} body={t('admin.waiveBody')} confirmLabel={t('admin.waive')} danger busy={busy} error={error}
        onConfirm={() => void run(`/admin/bookings/${id}/waive-extra`)} onCancel={() => setAction(null)} />
      {typeof action === 'object' && action && (
        <ConfirmDialog open title={t('admin.retryRefundTitle', { amount: formatRupees(action.amountPaise) })} confirmLabel={t('admin.retryRefund')} busy={busy} error={error}
          onConfirm={() => void run(`/admin/refunds/${action.retry}/retry`)} onCancel={() => setAction(null)} />
      )}
      <ConfirmDialog
        open={action === 'adjust'}
        title={t('admin.adjustEndTitle')}
        body={
          <div className="stack" style={{ gap: 8, color: 'var(--ink)' }}>
            <div className="field">
              <label htmlFor="new-end">{t('admin.newEnd')}</label>
              <input id="new-end" type="datetime-local" className="input" value={endInput}
                min={b.startedAt ? toIstInput(b.startedAt) : undefined} max={b.endedAt ? toIstInput(b.endedAt) : undefined}
                onChange={(e) => setEndInput(e.target.value)} />
            </div>
            {newExtra !== null && <span>{t('admin.adjustEndBody', { amount: formatRupees(newExtra) })}</span>}
          </div>
        }
        confirmLabel={t('admin.adjustEnd')}
        busy={busy || !validEnd}
        error={error}
        onConfirm={() => void run(`/admin/bookings/${id}/adjust-end`, { endedAt: newEnd })}
        onCancel={() => setAction(null)}
      />
    </>
  );
}
