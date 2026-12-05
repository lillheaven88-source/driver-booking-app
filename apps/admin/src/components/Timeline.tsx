import { formatIstDateTime } from '@dilber/web-kit';
import { useTranslation } from 'react-i18next';
import type { BookingDetail } from '../types.ts';

export function Timeline({ events }: { events: BookingDetail['events'] }) {
  const { t } = useTranslation();
  return (
    <ul className="timeline">
      {events.map((e, i) => (
        <li key={i}>
          <b>{t(`status.${e.state}`)}</b> <span className="muted">· {formatIstDateTime(e.at)}</span>
          {e.note && <div className="muted" style={{ fontSize: 13 }}>{e.note}</div>}
        </li>
      ))}
    </ul>
  );
}
