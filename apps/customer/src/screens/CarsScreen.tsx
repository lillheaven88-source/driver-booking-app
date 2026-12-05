import { api, ConfirmDialog, EmptyState, errorMessage, ErrorNote, Spinner } from '@dilber/web-kit';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AddCarForm } from '../components/AddCarForm.tsx';
import type { Car } from '../types.ts';

export function CarsScreen() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const cars = useQuery({ queryKey: ['cars'], queryFn: () => api<Car[]>('/cars') });
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Car | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api(`/cars/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cars'] }),
    onError: (e) => setError(errorMessage(e, t)),
    onSettled: () => setRemoving(null),
  });

  return (
    <>
      <h1>{t('customer.carsTitle')}</h1>
      {cars.isPending && <Spinner />}
      {cars.data?.length === 0 && !adding && <EmptyState>{t('customer.noCars')}</EmptyState>}
      {cars.data?.map((c) => (
        <div key={c.id} className="card row">
          <div>
            <b>{c.make} {c.model}</b>
            <div className="muted">{c.regNo} · {t(`customer.${c.transmission}`)}</div>
          </div>
          <button className="btn btn-ghost btn-sm" aria-label={t('customer.removeCar', { name: `${c.make} ${c.model}` })} onClick={() => { setError(null); setRemoving(c); }}>
            {t('customer.remove')}
          </button>
        </div>
      ))}
      <ErrorNote message={error} />
      {adding ? (
        <AddCarForm onDone={() => setAdding(false)} />
      ) : (
        <button className="btn btn-accent" onClick={() => setAdding(true)}>{t('customer.addCar')}</button>
      )}
      <ConfirmDialog
        open={!!removing}
        title={t('customer.removeCarTitle', { name: removing ? `${removing.make} ${removing.model}` : '' })}
        body={t('customer.removeCarBody')}
        confirmLabel={t('customer.remove')}
        danger
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}
