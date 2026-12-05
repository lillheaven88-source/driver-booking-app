import type { BookingState } from '@dilber/shared';

export type DriverProfile = {
  licenceNo: string | null;
  transmissions: ('manual' | 'automatic')[];
  approvalStatus: 'incomplete' | 'pending_approval' | 'approved' | 'rejected';
  rejectReason: string | null;
  online: boolean;
  documents: ('photo' | 'licence' | 'aadhaar')[];
  dropouts: number;
  resubmitted: boolean;
};

export type Offer = {
  bookingId: string;
  pickup: { lat: number; lng: number; address: string };
  distanceKm: number;
  hours: number;
  transmission: string;
  estimatedEarningPaise: number;
  expiresAt: number;
};

export type DriverBooking = {
  id: string;
  state: BookingState;
  pickup: { lat: number; lng: number; address: string };
  hoursBooked: number;
  car: { make: string; model: string; regNo: string; transmission: string } | null;
  customer: { id: string; name: string; phone?: string | null } | null;
  startedAt: number | null;
  endedAt: number | null;
};

export type LedgerEntry = { id: string; bookingId: string | null; type: 'earning' | 'adjustment' | 'payout'; amountPaise: number; note: string | null; createdAt: number };
export type Earnings = { balance: { earnedPaise: number; paidPaise: number; owedPaise: number }; entries: LedgerEntry[] };
