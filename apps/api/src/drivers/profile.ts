import type { Transmission } from '@dilber/shared';
import type { Db } from '../db/index.ts';
import { DOC_KINDS } from './docs-store.ts';

export type ApprovalStatus = 'incomplete' | 'pending_approval' | 'approved' | 'rejected';

export type DriverProfileRow = {
  user_id: string;
  licence_no: string | null;
  transmissions: string;
  approval_status: ApprovalStatus;
  reject_reason: string | null;
  rejected_at: number | null;
  online: number;
  last_lat: number | null;
  last_lng: number | null;
  last_seen_at: number | null;
  dropouts: number;
  resubmitted: number;
};

export function getProfileRow(db: Db, driverId: string): DriverProfileRow | undefined {
  return db.prepare('SELECT * FROM driver_profiles WHERE user_id = ?').get(driverId) as DriverProfileRow | undefined;
}

export function profileView(db: Db, r: DriverProfileRow) {
  const kinds = (db.prepare('SELECT kind FROM driver_documents WHERE driver_id = ?').all(r.user_id) as { kind: string }[]).map(
    (x) => x.kind,
  );
  return {
    licenceNo: r.licence_no,
    transmissions: r.transmissions ? (r.transmissions.split(',') as Transmission[]) : [],
    approvalStatus: r.approval_status,
    rejectReason: r.reject_reason,
    online: r.online === 1,
    documents: DOC_KINDS.filter((k) => kinds.includes(k)),
    dropouts: r.dropouts,
    resubmitted: r.resubmitted === 1,
  };
}

export function isComplete(db: Db, r: DriverProfileRow): boolean {
  const n = (db.prepare('SELECT count(DISTINCT kind) AS n FROM driver_documents WHERE driver_id = ?').get(r.user_id) as { n: number }).n;
  return !!r.licence_no && r.transmissions.length > 0 && n === DOC_KINDS.length;
}

/** incomplete <-> pending_approval as data changes; never touches approved/rejected. */
export function refreshCompleteness(db: Db, driverId: string) {
  const r = getProfileRow(db, driverId);
  if (!r || r.approval_status === 'approved') return;
  const next = isComplete(db, r) ? 'pending_approval' : 'incomplete';
  if (r.approval_status === 'rejected') {
    // Re-application: clears the rejection (and with it the 30-day document purge clock).
    db.prepare(
      'UPDATE driver_profiles SET approval_status = ?, reject_reason = NULL, rejected_at = NULL, resubmitted = 1 WHERE user_id = ?',
    ).run(next, driverId);
    return;
  }
  db.prepare('UPDATE driver_profiles SET approval_status = ? WHERE user_id = ?').run(next, driverId);
}
