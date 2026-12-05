import { api, ConfirmDialog, errorMessage, formatRupees, Spinner } from '@dilber/web-kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTable } from '../components/DataTable.tsx';
import type { PayoutRow } from '../types.ts';
import { istWeek, shiftWeek, type WeekRange } from '../week.ts';

export function PayoutsScreen() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [week, setWeek] = useState<WeekRange>(() => istWeek(Date.now()));
  const q = useQuery({ queryKey: ['admin', 'payouts', week.from], queryFn: () => api<PayoutRow[]>(`/admin/payouts?from=${week.from}&to=${week.to}`) });
  const [paying, setPaying] = useState<PayoutRow | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (r: PayoutRow) => {
    setPaying(r);
    setAmount((r.owedPaise / 100).toFixed(2));
    setNote('');
    setError(null);
  };
  const paise = Math.round(Number(amount) * 100);
  const valid = paying != null && Number.isFinite(paise) && paise > 0 && paise <= paying.owedPaise && note.trim().length > 0;

  const record = async () => {
    if (!paying) return;
    setBusy(true);
    setError(null);
    try {
      await api('/admin/payouts', { method: 'POST', body: { driverId: paying.driverId, amountPaise: paise, note: note.trim() } });
      await qc.invalidateQueries({ queryKey: ['admin', 'payouts'] });
      setPaying(null);
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1>{t('admin.navPayouts')}</h1>
      <div className="toolbar">
        <button className="btn btn-ghost btn-sm" onClick={() => setWeek((w) => shiftWeek(w, -1))}>← {t('admin.prevWeek')}</button>
        <b style={{ padding: '6px 10px' }}>{t('admin.week')}: {week.label}</b>
        <button className="btn btn-ghost btn-sm" onClick={() => setWeek((w) => shiftWeek(w, 1))}>{t('admin.nextWeek')} →</button>
      </div>
      {q.isPending ? <Spinner /> : (
        <DataTable
          rows={(q.data ?? []).map((r) => ({ ...r, id: r.driverId }))}
          empty={t('admin.noDriversHere')}
          columns={[
            { key: 'name', header: t('admin.driver'), render: (r) => <b>{r.name}</b> },
            { key: 'phone', header: t('admin.phone'), render: (r) => r.phone ?? '—' },
            { key: 'period', header: t('admin.periodEarned'), render: (r) => formatRupees(r.periodEarnedPaise) },
            { key: 'owed', header: t('admin.owed'), render: (r) => <b>{formatRupees(r.owedPaise)}</b> },
            { key: 'act', header: '', render: (r) => (r.owedPaise > 0 ? <button className="btn btn-accent btn-sm" onClick={() => open(r)}>{t('admin.recordPayout')}</button> : null) },
          ]}
        />
      )}
      <ConfirmDialog
        open={!!paying}
        title={t('admin.payoutTitle', { name: paying?.name ?? '' })}
        body={
          <div className="stack" style={{ gap: 10, color: 'var(--ink)' }}>
            <div className="field"><label htmlFor="po-amount">{t('admin.payoutAmount')}</label><input id="po-amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="field"><label htmlFor="po-note">{t('admin.payoutNote')}</label><input id="po-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
            {error && <span className="field-error">{error}</span>}
          </div>
        }
        confirmLabel={t('admin.payoutConfirm', { amount: Number.isFinite(paise) ? formatRupees(paise) : '' })}
        busy={busy || !valid}
        onConfirm={() => void record()}
        onCancel={() => setPaying(null)}
      />
    </>
  );
}
