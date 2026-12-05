import type { ReactNode } from 'react';
import { LiveScreen } from './screens/LiveScreen.tsx';

export const routes: Record<string, ReactNode> = {
  '/': <LiveScreen />,
};
