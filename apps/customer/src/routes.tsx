import type { ReactNode } from 'react';
import { BookingScreen } from './screens/BookingScreen.tsx';
import { BookScreen } from './screens/BookScreen.tsx';
import { HistoryScreen } from './screens/HistoryScreen.tsx';

/** Screens beyond the shell (cars lives in App). */
export const routes: Record<string, ReactNode> = {
  '/': <BookScreen />,
  '/booking/:id': <BookingScreen />,
  '/history': <HistoryScreen />,
};
