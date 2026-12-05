import type { BookingState, PricingSettings } from '@dilber/shared';

export type Person = { id: string; name: string; photoUrl: string | null; phone: string | null };
export type AdminBooking = {
  id: string;
  state: BookingState;
  customerId: string;
  driverId: string | null;
  customer: Person | null;
  driver: Person | null;
  car: { make: string; model: string; regNo: string; transmission: string } | null;
  pickup: { lat: number; lng: number; address: string };
  hoursBooked: number;
  otp: string;
  upfrontPaise: number;
  finalPaise: number | null;
  extraDuePaise: number;
  extraWaived: boolean;
  startedAt: number | null;
  endedAt: number | null;
  createdAt: number;
  pricing: PricingSettings;
};
export type OnlineDriver = { id: string; name: string; phone: string | null; lat: number | null; lng: number | null; lastSeenAt: number | null; bookingState: BookingState | null };
export type Payment = { id: string; bookingId: string; kind: 'upfront' | 'extra'; orderId: string; paymentId: string | null; amountPaise: number; status: 'created' | 'captured' | 'failed'; createdAt: number };
export type BookingDetail = {
  booking: AdminBooking;
  events: { state: BookingState; actorId: string | null; note: string | null; at: number }[];
  offers: { driverId: string; round: number; status: string; createdAt: number }[];
  payments: Omit<Payment, 'id' | 'bookingId'>[];
  refunds: { id: string; refundId: string; amountPaise: number; status: 'pending' | 'failed' | 'done'; createdAt: number }[];
};
export type DriverRow = { id: string; name: string; email: string; phone: string | null; status: 'active' | 'suspended'; approvalStatus: string; online: number; dropouts: number; resubmitted: number };
export type PayoutRow = { driverId: string; name: string; phone: string | null; periodEarnedPaise: number; earnedPaise: number; paidPaise: number; owedPaise: number };

export const LIVE_STATES: BookingState[] = ['pending_payment', 'requested', 'assigned', 'arriving', 'in_progress', 'awaiting_payment'];
