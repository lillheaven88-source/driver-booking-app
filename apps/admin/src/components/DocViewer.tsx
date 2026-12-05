import { useEffect, useState } from 'react';

/** Loads an identity document through the API (admin-only, logged server-side) without caching it. */
export function DocViewer({ docId, label }: { docId: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    fetch(`/api/admin/documents/${docId}`, { credentials: 'include', cache: 'no-store' })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(b);
        setUrl(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [docId]);
  return (
    <figure style={{ margin: 0 }}>
      {url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={label} /></a> : <div className="card muted">{failed ? '—' : '…'}</div>}
      <figcaption className="lbl" style={{ marginTop: 4 }}>{label}</figcaption>
    </figure>
  );
}
