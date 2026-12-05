import { api, errorMessage } from '@dilber/web-kit';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { downscaleImage } from '../image.ts';
import type { DriverProfile } from '../types.ts';

export function DocUpload({ kind, label, done, onUploaded }: { kind: 'photo' | 'licence' | 'aadhaar'; label: string; done: boolean; onUploaded: (p: DriverProfile) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await downscaleImage(file);
      const form = new FormData();
      form.append('file', blob, `${kind}.jpg`);
      onUploaded(await api<DriverProfile>(`/driver/documents/${kind}`, { method: 'POST', form }));
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  const action = done ? t('driver.replace') : t('driver.upload');
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <div className="row">
        <span>{done ? '✅' : '⬜'} {label}</span>
        <label htmlFor={id} className="btn btn-ghost btn-sm" role="button" aria-label={`${action} ${label}`}>
          {busy ? t('driver.uploading') : action}
        </label>
        <input id={id} aria-label={label} type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
      </div>
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}
