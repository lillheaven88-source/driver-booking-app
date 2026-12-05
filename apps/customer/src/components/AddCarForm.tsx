import { api, errorMessage, ErrorNote } from '@dilber/web-kit';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Car } from '../types.ts';

export function AddCarForm({ onDone }: { onDone: (car: Car) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [regNo, setRegNo] = useState('');
  const [transmission, setTransmission] = useState<'manual' | 'automatic'>('manual');
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => api<Car>('/cars', { method: 'POST', body: { make: make.trim(), model: model.trim(), regNo: regNo.trim(), transmission } }),
    onSuccess: async (car) => {
      await qc.invalidateQueries({ queryKey: ['cars'] });
      onDone(car);
    },
    onError: (e) => setError(errorMessage(e, t)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    save.mutate();
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="field"><label htmlFor="make">{t('customer.make')}</label><input id="make" className="input" required value={make} onChange={(e) => setMake(e.target.value)} placeholder="Maruti" /></div>
      <div className="field"><label htmlFor="model">{t('customer.model')}</label><input id="model" className="input" required value={model} onChange={(e) => setModel(e.target.value)} placeholder="Swift" /></div>
      <div className="field"><label htmlFor="reg">{t('customer.regNo')}</label><input id="reg" className="input" required value={regNo} onChange={(e) => setRegNo(e.target.value)} placeholder="KA 01 AB 1234" autoCapitalize="characters" /></div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="lbl">{t('customer.transmission')}</legend>
        <div className="row" style={{ justifyContent: 'flex-start' }}>
          {(['manual', 'automatic'] as const).map((v) => (
            <label key={v} className="pill" style={{ padding: '8px 14px', fontSize: 14, background: transmission === v ? 'var(--marigold)' : undefined }}>
              <input type="radio" name="transmission" value={v} checked={transmission === v} onChange={() => setTransmission(v)} style={{ marginRight: 6 }} />
              {t(`customer.${v}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <ErrorNote message={error} />
      <button className="btn btn-accent" disabled={save.isPending}>{t('customer.saveCar')}</button>
    </form>
  );
}
