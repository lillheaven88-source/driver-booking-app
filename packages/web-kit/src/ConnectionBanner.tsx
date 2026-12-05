import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSocket } from './socket.tsx';

/** Slim banner while the live connection is down (after it worked once). */
export function ConnectionBanner() {
  const { t } = useTranslation();
  const { connected, everConnected } = useSocket();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (connected || !everConnected) {
      setShow(false);
      return;
    }
    const id = setTimeout(() => setShow(true), 2000);
    return () => clearTimeout(id);
  }, [connected, everConnected]);
  return show ? <div className="banner" role="status">{t('common.reconnecting')}</div> : null;
}
