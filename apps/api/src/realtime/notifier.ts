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
  /** prevDriverId: the driver unassigned by this change (so they hear about it too). */
  bookingUpdated(b: Booking, prevDriverId?: string | null): void;
  offerNew(driverId: string, offer: OfferView): void;
  offerWithdrawn(driverId: string, bookingId: string): void;
  driverLocation(bookingId: string, lat: number, lng: number): void;
  adminAlert(kind: string, payload: object): void;
  /** Every location ping from an online driver (admins' live map). */
  driverPresence(driverId: string, lat: number, lng: number): void;
}

export const noopNotifier: Notifier = {
  bookingUpdated() {},
  offerNew() {},
  offerWithdrawn() {},
  driverLocation() {},
  adminAlert() {},
  driverPresence() {},
};

/** Forwards to a target set later (the socket notifier exists only after the HTTP server starts). */
export class RelayNotifier implements Notifier {
  target: Notifier = noopNotifier;
  bookingUpdated(b: Booking, prevDriverId?: string | null) {
    this.target.bookingUpdated(b, prevDriverId);
  }
  offerNew(driverId: string, offer: OfferView) {
    this.target.offerNew(driverId, offer);
  }
  offerWithdrawn(driverId: string, bookingId: string) {
    this.target.offerWithdrawn(driverId, bookingId);
  }
  driverLocation(bookingId: string, lat: number, lng: number) {
    this.target.driverLocation(bookingId, lat, lng);
  }
  adminAlert(kind: string, payload: object) {
    this.target.adminAlert(kind, payload);
  }
  driverPresence(driverId: string, lat: number, lng: number) {
    this.target.driverPresence(driverId, lat, lng);
  }
}
