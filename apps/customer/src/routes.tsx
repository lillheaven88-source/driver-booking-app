import type { ReactNode } from 'react';
import { BookScreen } from './screens/BookScreen.tsx';

/** Screens beyond the shell (cars lives in App). */
export const routes: Record<string, ReactNode> = {
  '/': <BookScreen />,
};
