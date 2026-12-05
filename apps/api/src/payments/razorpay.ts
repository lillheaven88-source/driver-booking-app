import { createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';
import type { PaymentGateway } from './gateway.ts';

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export class RazorpayGateway implements PaymentGateway {
  readonly mode = 'razorpay' as const;
  readonly keyId: string;
  private keySecret: string;
  private webhookSecret: string;
  private client: InstanceType<typeof Razorpay>;

  constructor(keyId: string, keySecret: string, webhookSecret: string, client?: InstanceType<typeof Razorpay>) {
    this.keyId = keyId;
    this.keySecret = keySecret;
    this.webhookSecret = webhookSecret;
    this.client = client ?? new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  async createOrder(amountPaise: number, receipt: string) {
    // Auto-capture: otherwise authorized payments are auto-refunded by Razorpay after a few days.
    const o = await this.client.orders.create({ amount: amountPaise, currency: 'INR', receipt, payment_capture: true });
    return { orderId: o.id };
  }

  verifyCheckoutSignature(p: { orderId: string; paymentId: string; signature: string }) {
    const expected = createHmac('sha256', this.keySecret).update(`${p.orderId}|${p.paymentId}`).digest('hex');
    return safeEqualHex(expected, p.signature);
  }

  verifyWebhook(rawBody: string, signature: string) {
    if (!this.webhookSecret) return false;
    const expected = createHmac('sha256', this.webhookSecret).update(rawBody).digest('hex');
    return safeEqualHex(expected, signature);
  }

  async refund(paymentId: string, amountPaise: number) {
    const r = await this.client.payments.refund(paymentId, { amount: amountPaise });
    return { refundId: r.id };
  }
}
