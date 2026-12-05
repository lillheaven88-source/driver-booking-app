import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Deps } from '../app.ts';
import { tx } from '../db/index.ts';
import { notFound } from '../lib/errors.ts';
import { newId } from '../lib/ids.ts';

export type DocKind = 'photo' | 'licence' | 'aadhaar';
export const DOC_KINDS: DocKind[] = ['photo', 'licence', 'aadhaar'];
const REJECTED_RETENTION_MS = 30 * 24 * 3600_000;

export function encryptBuffer(buf: Buffer, keyHex: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
  const data = Buffer.concat([cipher.update(buf), cipher.final()]);
  return { data, iv: iv.toString('hex'), authTag: cipher.getAuthTag().toString('hex') };
}

export function decryptBuffer(data: Buffer, iv: string, authTag: string, keyHex: string): Buffer {
  const d = createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), Buffer.from(iv, 'hex'));
  d.setAuthTag(Buffer.from(authTag, 'hex'));
  return Buffer.concat([d.update(data), d.final()]);
}

const fileOf = (deps: Deps, id: string) => join(deps.config.docsDir, `${id}.bin`);

function removeFile(deps: Deps, id: string) {
  rmSync(fileOf(deps, id), { force: true });
}

/** Saves (replacing any previous document of the same kind). Returns the new document id. */
export function saveDocument(deps: Deps, driverId: string, kind: DocKind, mime: string, buf: Buffer): string {
  mkdirSync(deps.config.docsDir, { recursive: true });
  const id = newId('doc');
  const enc = encryptBuffer(buf, deps.config.docsEncKeyHex);
  writeFileSync(fileOf(deps, id), enc.data);
  const old = tx(deps.db, () => {
    const prev = deps.db.prepare('SELECT id FROM driver_documents WHERE driver_id = ? AND kind = ?').all(driverId, kind) as {
      id: string;
    }[];
    deps.db.prepare('DELETE FROM driver_documents WHERE driver_id = ? AND kind = ?').run(driverId, kind);
    deps.db
      .prepare('INSERT INTO driver_documents (id, driver_id, kind, mime, iv, auth_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, driverId, kind, mime, enc.iv, enc.authTag, deps.clock.now());
    return prev;
  });
  for (const p of old) removeFile(deps, p.id);
  return id;
}

export function readDocument(deps: Deps, docId: string, viewerId: string): { mime: string; data: Buffer } {
  const r = deps.db.prepare('SELECT * FROM driver_documents WHERE id = ?').get(docId) as
    | { id: string; mime: string; iv: string; auth_tag: string }
    | undefined;
  if (!r) throw notFound('document_not_found');
  const data = decryptBuffer(readFileSync(fileOf(deps, r.id)), r.iv, r.auth_tag, deps.config.docsEncKeyHex);
  deps.db
    .prepare('INSERT INTO doc_access_log (id, document_id, admin_id, at) VALUES (?, ?, ?, ?)')
    .run(newId('dal'), r.id, viewerId, deps.clock.now());
  return { mime: r.mime, data };
}

export function listDocuments(deps: Deps, driverId: string) {
  return deps.db
    .prepare('SELECT id, kind, mime, created_at AS createdAt FROM driver_documents WHERE driver_id = ? ORDER BY kind')
    .all(driverId) as { id: string; kind: DocKind; mime: string; createdAt: number }[];
}

export function purgeRejectedDocuments(deps: Deps): number {
  const cutoff = deps.clock.now() - REJECTED_RETENTION_MS;
  const docs = deps.db
    .prepare(
      `SELECT d.id FROM driver_documents d JOIN driver_profiles p ON p.user_id = d.driver_id
       WHERE p.approval_status = 'rejected' AND p.rejected_at <= ?`,
    )
    .all(cutoff) as { id: string }[];
  for (const d of docs) {
    removeFile(deps, d.id);
    deps.db.prepare('DELETE FROM driver_documents WHERE id = ?').run(d.id);
  }
  return docs.length;
}
