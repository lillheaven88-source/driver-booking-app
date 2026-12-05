import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

const REASONS = ['dropFlat', 'dropEmergency', 'dropFar', 'dropOther'] as const;

export function DropoutSheet({ open, busy, onSubmit, onCancel }: { open: boolean; busy: boolean; onSubmit: (reason: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [choice, setChoice] = useState<(typeof REASONS)[number] | null>(null);
  const [other, setOther] = useState('');
  if (!open) return null;
  const reason = choice === 'dropOther' ? other.trim() : choice ? t(`driver.${choice}`) : '';
  return (
    <div className="dialog-backdrop" onClick={onCancel}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.stopPropagation()}>
        <h2 id={id} style={{ fontSize: 20 }}>{t('driver.dropoutTitle')}</h2>
        <div className="stack" style={{ gap: 8 }}>
          {REASONS.map((r) => (
            <label key={r} className="card" style={{ padding: 10 }}>
              <input type="radio" name="reason" checked={choice === r} onChange={() => setChoice(r)} /> {t(`driver.${r}`)}
            </label>
          ))}
          {choice === 'dropOther' && <input className="input" aria-label={t('driver.dropOther')} value={other} onChange={(e) => setOther(e.target.value)} maxLength={200} />}
        </div>
        <div className="dialog-actions">
          <button className="btn btn-ghost" onClick={onCancel}>{t('common.cancel')}</button>
          <button className="btn btn-danger" disabled={busy || !reason} onClick={() => onSubmit(reason)}>{t('driver.dropoutConfirm')}</button>
        </div>
      </div>
    </div>
  );
}
