import type { Config } from '../config.ts';
import { MockGateway } from './mock.ts';
import { RazorpayGateway } from './razorpay.ts';

export interface PaymentGateway {
  readonly mode: 'razorpay' | 'mock';
  readonly keyId: string | null;
  createOrder(amountPaise: number, receipt: string): Promise<{ orderId: string }>;
  verifyCheckoutSignature(p: { orderId: string; paymentId: string; signature: string }): boolean;
  verifyWebhook(rawBody: string, signature: string): boolean;
  refund(paymentId: string, amountPaise: number): Promise<{ refundId: string }>;
}

export function createGateway(config: Config): PaymentGateway {
  if (config.razorpayKeyId && config.razorpayKeySecret) {
    return new RazorpayGateway(config.razorpayKeyId, config.razorpayKeySecret, config.razorpayWebhookSecret ?? '');
  }
  if (config.nodeEnv === 'production') {
    throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required in production');
  }
  return new MockGateway();
}
