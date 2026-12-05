import type { ReactNode } from 'react';
import { JobTakeover } from './components/JobTakeover.tsx';
import { HomeScreen } from './screens/HomeScreen.tsx';

export const routes: Record<string, ReactNode> = {
  '/': <HomeScreen />,
};
export const overlay: ReactNode = <JobTakeover />;
