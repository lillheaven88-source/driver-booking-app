import type { ReactNode } from 'react';
import { JobTakeover } from './components/JobTakeover.tsx';
import { EarningsScreen } from './screens/EarningsScreen.tsx';
import { HomeScreen } from './screens/HomeScreen.tsx';
import { JobScreen } from './screens/JobScreen.tsx';

export const routes: Record<string, ReactNode> = {
  '/': <HomeScreen />,
  '/job/:id': <JobScreen />,
  '/earnings': <EarningsScreen />,
};
export const overlay: ReactNode = <JobTakeover />;
