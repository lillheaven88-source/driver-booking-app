import type { Role } from '@dilber/shared';
import type { Db } from '../db/index.ts';

export type User = {
  id: string;
  role: Role;
  email: string;
  name: string;
  photoUrl: string | null;
  phone: string | null;
  phoneVerified: boolean;
  status: 'active' | 'suspended';
  createdAt: number;
};

export type UserRow = {
  id: string;
  role: Role;
  google_sub: string;
  email: string;
  name: string;
  photo_url: string | null;
  phone: string | null;
  phone_verified: number;
  status: 'active' | 'suspended';
  created_at: number;
};

export function toUser(r: UserRow): User {
  return {
    id: r.id,
    role: r.role,
    email: r.email,
    name: r.name,
    photoUrl: r.photo_url,
    phone: r.phone,
    phoneVerified: r.phone_verified === 1,
    status: r.status,
    createdAt: r.created_at,
  };
}

export function getUser(db: Db, id: string): User | null {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  return r ? toUser(r) : null;
}
