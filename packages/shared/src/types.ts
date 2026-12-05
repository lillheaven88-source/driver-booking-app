export type Role = 'customer' | 'driver' | 'admin';

export const BOOKING_STATES = [
  'pending_payment',
  'requested',
  'assigned',
  'arriving',
  'in_progress',
  'awaiting_payment',
  'completed',
  'unmatched',
  'cancelled',
] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

export type Transmission = 'manual' | 'automatic';
