import type { BookingState } from '@dilber/shared';
import { useTranslation } from 'react-i18next';

export function StatusPill({ state }: { state: BookingState }) {
  const { t } = useTranslation();
  return <span className={`pill pill-${state}`}>{t(`status.${state}`)}</span>;
}
