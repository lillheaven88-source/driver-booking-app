import type { ReactNode } from 'react';
import { BookingDetailScreen } from './screens/BookingDetailScreen.tsx';
import { BookingsScreen } from './screens/BookingsScreen.tsx';
import { DriverDetailScreen } from './screens/DriverDetailScreen.tsx';
import { DriversScreen } from './screens/DriversScreen.tsx';
import { LiveScreen } from './screens/LiveScreen.tsx';
import { PaymentsScreen } from './screens/PaymentsScreen.tsx';
import { PayoutsScreen } from './screens/PayoutsScreen.tsx';
import { SettingsScreen } from './screens/SettingsScreen.tsx';
import { UnpaidScreen } from './screens/UnpaidScreen.tsx';

export const routes: Record<string, ReactNode> = {
  '/': <LiveScreen />,
  '/bookings': <BookingsScreen />,
  '/bookings/:id': <BookingDetailScreen />,
  '/drivers': <DriversScreen />,
  '/drivers/:id': <DriverDetailScreen />,
  '/unpaid': <UnpaidScreen />,
  '/payments': <PaymentsScreen />,
  '/payouts': <PayoutsScreen />,
  '/settings': <SettingsScreen />,
};
