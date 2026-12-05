import type { BookingState, PricingSettings } from '@dilber/shared';

export type Car = { id: string; make: string; model: string; regNo: string; transmission: 'manual' | 'automatic' };

export type Person = { id: string; name: string; photoUrl: string | null; phone: string | null };

export type Booking = {
  id: string;
  state: BookingState;
  carId: string;
  car: Car | null;
  driverId: string | null;
  driver: Person | null;
  pickup: { lat: number; lng: number; address: string };
  hoursBooked: number;
  otp: string;
  upfrontPaise: number;
  finalPaise: number | null;
  extraDuePaise: number;
  extraWaived: boolean;
  assignedAt: number | null;
  arrivedAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  createdAt: number;
  pricing: PricingSettings;
};

export type OrderInfo = { orderId: string; amountPaise: number; keyId: string | null; mode: 'mock' | 'razorpay' };
