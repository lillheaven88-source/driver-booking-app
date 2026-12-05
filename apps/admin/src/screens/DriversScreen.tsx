import { api, Spinner } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { DataTable } from '../components/DataTable.tsx';
import type { DriverRow } from '../types.ts';

const TABS = [
  ['pending_approval', 'admin.driversPending'],
  ['approved', 'admin.driversApproved'],
  ['rejected', 'admin.driversRejected'],
  ['', 'admin.all'],
] as const;

export function DriversScreen() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [status, setStatus] = useState<string>('pending_approval');
  const q = useQuery({ queryKey: ['admin', 'drivers', status || 'all'], queryFn: () => api<DriverRow[]>(`/admin/drivers${status ? `?status=${status}` : ''}`) });
  return (
    <>
      <h1>{t('admin.navDrivers')}</h1>
      <div className="tabs" role="group">
        {TABS.map(([v, label]) => (
          <button key={v || 'all'} aria-pressed={status === v} onClick={() => setStatus(v)}>{t(label)}</button>
        ))}
      </div>
      {q.isPending ? <Spinner /> : (
        <DataTable
          rows={q.data ?? []}
          empty={t('admin.noDriversHere')}
          onRowClick={(d) => nav(`/drivers/${d.id}`)}
          columns={[
            { key: 'name', header: t('admin.driver'), render: (d) => <><b>{d.name}</b>{d.resubmitted ? <span className="pill" style={{ marginLeft: 8, background: '#fde9c7' }}>{t('admin.resubmitted')}</span> : null}</> },
            { key: 'phone', header: t('admin.phone'), render: (d) => d.phone ?? '—' },
            { key: 'email', header: 'Email', render: (d) => d.email },
            { key: 'status', header: t('admin.status'), render: (d) => `${d.approvalStatus}${d.status === 'suspended' ? ' · suspended' : ''}` },
            { key: 'online', header: 'Online', render: (d) => (d.online ? '🟢' : '—') },
            { key: 'dropouts', header: t('admin.dropouts'), render: (d) => d.dropouts },
          ]}
        />
      )}
    </>
  );
}
