import { useQuery } from '@tanstack/react-query';
import { api } from './api.ts';

export type PublicConfig = {
  googleClientId: string | null;
  devTools: boolean;
  paymentsMode: 'mock' | 'razorpay';
  razorpayKeyId: string | null;
};

export const usePublicConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => api<PublicConfig>('/config/public'), staleTime: Infinity });
