import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export function Spinner() {
  const { t } = useTranslation();
  return <div className="spinner" role="status" aria-label={t('common.loading')} />;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="muted center" style={{ padding: 24 }}>{children}</p>;
}

export function ErrorNote({ message }: { message: string | null | undefined }) {
  return message ? <p className="alert" role="alert">{message}</p> : null;
}
