import { api, ApiError, errorMessage, ErrorNote, Spinner } from '@dilber/web-kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

type Settings = Record<string, number | number[]>;
type FieldDef = { key: string; label: string; kind: 'rupees' | 'int' | 'pct' | 'list' };

const GROUPS: { title: string; fields: FieldDef[] }[] = [
  { title: 'admin.pricing', fields: [
    { key: 'hourlyRatePaise', label: 'admin.s_hourlyRate', kind: 'rupees' },
    { key: 'nightSurchargePerHourPaise', label: 'admin.s_nightSurcharge', kind: 'rupees' },
    { key: 'nightStartHour', label: 'admin.s_nightStart', kind: 'int' },
    { key: 'nightEndHour', label: 'admin.s_nightEnd', kind: 'int' },
    { key: 'minHours', label: 'admin.s_minHours', kind: 'int' },
    { key: 'commissionPct', label: 'admin.s_commission', kind: 'pct' },
  ] },
  { title: 'admin.matching', fields: [
    { key: 'matchRadiiKm', label: 'admin.s_radii', kind: 'list' },
    { key: 'matchBatchSize', label: 'admin.s_batch', kind: 'int' },
    { key: 'offerWindowSec', label: 'admin.s_offerWindow', kind: 'int' },
    { key: 'matchTimeoutSec', label: 'admin.s_timeout', kind: 'int' },
  ] },
  { title: 'admin.presence', fields: [
    { key: 'locationStaleSec', label: 'admin.s_locationStale', kind: 'int' },
    { key: 'dropoutStaleSec', label: 'admin.s_dropoutStale', kind: 'int' },
  ] },
  { title: 'admin.trips', fields: [
    { key: 'autoEndExtraHours', label: 'admin.s_autoEnd', kind: 'int' },
    { key: 'upfrontStartOffsetMin', label: 'admin.s_upfrontOffset', kind: 'int' },
  ] },
];
const FIELDS = GROUPS.flatMap((g) => g.fields);

const toText = (f: FieldDef, v: number | number[]) =>
  f.kind === 'rupees' ? String((v as number) / 100) : f.kind === 'list' ? (v as number[]).join(', ') : String(v);
const fromText = (f: FieldDef, s: string): number | number[] =>
  f.kind === 'rupees' ? Math.round(Number(s) * 100) : f.kind === 'list' ? s.split(',').map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x)) : Number(s);

export function SettingsScreen() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api<Settings>('/admin/settings') });
  const [form, setForm] = useState<Record<string, string>>({});
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (q.data) setForm(Object.fromEntries(FIELDS.map((f) => [f.key, toText(f, q.data[f.key]!)])));
  }, [q.data]);

  if (q.isPending) return <Spinner />;
  const current = q.data!;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setIssues({});
    setSaved(false);
    const patch: Settings = {};
    for (const f of FIELDS) {
      const v = fromText(f, form[f.key] ?? '');
      if (JSON.stringify(v) !== JSON.stringify(current[f.key])) patch[f.key] = v;
    }
    try {
      const next = await api<Settings>('/admin/settings', { method: 'PATCH', body: patch });
      qc.setQueryData(['admin', 'settings'], next);
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'validation') {
        const list = (err.extra.issues as { path: (string | number)[]; message: string }[]) ?? [];
        setIssues(Object.fromEntries(list.map((i) => [String(i.path[0]), i.message])));
      }
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} style={{ maxWidth: 720 }}>
      <h1>{t('admin.navSettings')}</h1>
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="card stack" style={{ marginBottom: 14 }}>
          <legend className="lbl" style={{ padding: '0 6px' }}>{t(g.title)}</legend>
          {g.fields.map((f) => (
            <div key={f.key} className="field">
              <label htmlFor={`s-${f.key}`}>{t(f.label)}</label>
              <input id={`s-${f.key}`} className="input" inputMode={f.kind === 'list' ? 'text' : 'decimal'} value={form[f.key] ?? ''} onChange={(e) => setForm((cur) => ({ ...cur, [f.key]: e.target.value }))} />
              {issues[f.key] && <span className="field-error">{issues[f.key]}</span>}
            </div>
          ))}
        </fieldset>
      ))}
      <ErrorNote message={error} />
      {saved && <p className="card" role="status">{t('admin.settingsSaved')}</p>}
      <button className="btn btn-accent" style={{ maxWidth: 240 }} disabled={busy}>{t('common.save')}</button>
    </form>
  );
}
