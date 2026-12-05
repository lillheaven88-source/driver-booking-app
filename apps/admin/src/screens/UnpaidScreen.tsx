import { api, formatIstDateTime, formatRupees, Spinner } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { DataTable } from '../components/DataTable.tsx';
import type { AdminBooking } from '../types.ts';

export function UnpaidScreen() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['admin', 'unpaid'], queryFn: () => api<AdminBooking[]>('/admin/unpaid-extra') });
  return (
    <>
      <h1>{t('admin.navUnpaid')}</h1>
      {q.isPending ? <Spinner /> : (
        <DataTable
          rows={q.data ?? []}
          empty={t('admin.noUnpaid')}
          onRowClick={(b) => nav(`/bookings/${b.id}`)}
          columns={[
            { key: 'customer', header: t('admin.customer'), render: (b) => b.customer?.name ?? '—' },
            { key: 'phone', header: t('admin.phone'), render: (b) => b.customer?.phone ?? '—' },
            { key: 'driver', header: t('admin.driver'), render: (b) => b.driver?.name ?? '—' },
            { key: 'ended', header: t('admin.ended'), render: (b) => (b.endedAt ? formatIstDateTime(b.endedAt) : '—') },
            { key: 'due', header: t('admin.extraDue'), render: (b) => <b>{formatRupees(b.extraDuePaise)}</b> },
          ]}
        />
      )}
    </>
  );
}
