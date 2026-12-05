import type { PaymentGateway } from './gateway.ts';

/** Local-development gateway: no network, everything succeeds. */
export class MockGateway implements PaymentGateway {
  readonly mode = 'mock' as const;
  readonly keyId = null;
  orders: { orderId: string; amountPaise: number; receipt: string }[] = [];
  refunds: { paymentId: string; amountPaise: number }[] = [];
  private seq = 0;

  async createOrder(amountPaise: number, receipt: string) {
    const orderId = `order_mock_${++this.seq}`;
    this.orders.push({ orderId, amountPaise, receipt });
    return { orderId };
  }

  verifyCheckoutSignature(p: { orderId: string; paymentId: string; signature: string }) {
    return p.signature === 'mock_sig';
  }

  verifyWebhook(_rawBody: string, signature: string) {
    return signature === 'mock_webhook';
  }

  async refund(paymentId: string, amountPaise: number) {
    this.refunds.push({ paymentId, amountPaise });
    return { refundId: `rfnd_mock_${this.refunds.length}` };
  }
}
