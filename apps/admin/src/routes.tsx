import type { ReactNode } from 'react';
import { BookingDetailScreen } from './screens/BookingDetailScreen.tsx';
import { BookingsScreen } from './screens/BookingsScreen.tsx';
import { DriverDetailScreen } from './screens/DriverDetailScreen.tsx';
import { DriversScreen } from './screens/DriversScreen.tsx';
import { LiveScreen } from './screens/LiveScreen.tsx';

export const routes: Record<string, ReactNode> = {
  '/': <LiveScreen />,
  '/bookings': <BookingsScreen />,
  '/bookings/:id': <BookingDetailScreen />,
  '/drivers': <DriversScreen />,
  '/drivers/:id': <DriverDetailScreen />,
};
