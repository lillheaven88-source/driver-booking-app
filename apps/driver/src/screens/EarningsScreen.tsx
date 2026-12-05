import { api, EmptyState, formatIstDateTime, formatRupees, Spinner } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Earnings } from '../types.ts';

export function EarningsScreen() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['driver', 'earnings'], queryFn: () => api<Earnings>('/driver/earnings') });
  if (q.isPending) return <Spinner />;
  const e = q.data!;
  return (
    <>
      <h1>{t('driver.earningsTitle')}</h1>
      <div className="card">
        <div className="lbl">{t('driver.owed')}</div>
        <div className="big money">{formatRupees(e.balance.owedPaise)}</div>
      </div>
      {e.entries.length === 0 && <EmptyState>{t('driver.noEntries')}</EmptyState>}
      {e.entries.map((x) => {
        const sign = x.type === 'payout' ? -1 : 1;
        const amount = sign * x.amountPaise;
        return (
          <div key={x.id} className="card row">
            <div>
              <b>{t(`driver.${x.type}`)}</b>
              <div className="muted" style={{ fontSize: 13 }}>{formatIstDateTime(x.createdAt)}{x.note ? ` · ${x.note}` : ''}</div>
            </div>
            <b className="money" style={{ color: amount < 0 ? 'var(--terracotta)' : 'var(--green)' }}>{amount < 0 ? formatRupees(amount) : `+${formatRupees(amount)}`}</b>
          </div>
        );
      })}
    </>
  );
}
