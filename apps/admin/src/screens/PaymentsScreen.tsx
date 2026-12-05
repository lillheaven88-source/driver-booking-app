import { api, formatIstDateTime, formatRupees, Spinner } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { DataTable } from '../components/DataTable.tsx';
import { fromIstDate, toIstDate } from '../ist.ts';
import type { Payment } from '../types.ts';

export function PaymentsScreen() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [from, setFrom] = useState(() => toIstDate(Date.now() - 6 * 86_400_000));
  const [to, setTo] = useState(() => toIstDate(Date.now()));
  const range = { from: fromIstDate(from), to: fromIstDate(to) + 86_400_000 };
  const q = useQuery({ queryKey: ['admin', 'payments', from, to], queryFn: () => api<Payment[]>(`/admin/payments?from=${range.from}&to=${range.to}`) });
  const captured = (q.data ?? []).filter((p) => p.status === 'captured').reduce((s, p) => s + p.amountPaise, 0);
  return (
    <>
      <h1>{t('admin.navPayments')}</h1>
      <div className="toolbar">
        <div className="field"><label htmlFor="p-from" className="lbl">{t('admin.from')}</label><input id="p-from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field"><label htmlFor="p-to" className="lbl">{t('admin.to')}</label><input id="p-to" type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <b style={{ padding: 10 }}>{formatRupees(captured)}</b>
      </div>
      {q.isPending ? <Spinner /> : (
        <DataTable
          rows={q.data ?? []}
          empty={t('admin.noPayments')}
          onRowClick={(p) => nav(`/bookings/${p.bookingId}`)}
          columns={[
            { key: 'at', header: t('admin.created'), render: (p) => formatIstDateTime(p.createdAt) },
            { key: 'kind', header: 'Kind', render: (p) => p.kind },
            { key: 'status', header: t('admin.status'), render: (p) => p.status },
            { key: 'order', header: 'Order', render: (p) => <code>{p.orderId}</code> },
            { key: 'amount', header: t('admin.amount'), render: (p) => <b>{formatRupees(p.amountPaise)}</b> },
          ]}
        />
      )}
    </>
  );
}
