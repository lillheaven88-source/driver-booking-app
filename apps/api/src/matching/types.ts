export interface Matcher {
  start(bookingId: string, exclude?: string[]): void;
  stop(bookingId: string): void;
}
