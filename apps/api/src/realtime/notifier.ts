import type { Booking } from '../bookings/repo.ts';

export type OfferView = {
  bookingId: string;
  pickup: { lat: number; lng: number; address: string };
  distanceKm: number;
  hours: number;
  transmission: string;
  estimatedEarningPaise: number;
  expiresAt: number;
};

export interface Notifier {
  bookingUpdated(b: Booking): void;
  offerNew(driverId: string, offer: OfferView): void;
  offerWithdrawn(driverId: string, bookingId: string): void;
  driverLocation(bookingId: string, lat: number, lng: number): void;
  adminAlert(kind: string, payload: object): void;
}

export const noopNotifier: Notifier = {
  bookingUpdated() {},
  offerNew() {},
  offerWithdrawn() {},
  driverLocation() {},
  adminAlert() {},
};
