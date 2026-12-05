import { afterEach, expect, test, vi } from 'vitest';
import { mockApi } from '../../../packages/web-kit/test/utils.tsx';
import { payOrder } from '../src/payments.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as any).Razorpay;
});

const order = { orderId: 'order_1', amountPaise: 40000, keyId: 'rzp_test', mode: 'razorpay' as const };
const ctx = { name: 'Priya', email: 'p@x.com', phone: '+919876543210' };

function fakeRazorpay(behaviour: 'pay' | 'dismiss') {
  (window as any).Razorpay = class {
    opts: any;
    constructor(opts: any) {
      this.opts = opts;
    }
    on() {}
    open() {
      if (behaviour === 'pay') this.opts.handler({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
      else this.opts.modal.ondismiss();
    }
  };
}

test('razorpay success verifies the payment', async () => {
  const api = mockApi({ 'POST /payments/verify': { bookingId: 'b', state: 'requested' } });
  fakeRazorpay('pay');
  expect(await payOrder(order, ctx)).toEqual({ paid: true });
  expect(api.called('POST /payments/verify')[0]!.body).toEqual({ orderId: 'order_1', paymentId: 'pay_1', signature: 'sig' });
});

test('dismissing checkout resolves unpaid', async () => {
  mockApi({});
  fakeRazorpay('dismiss');
  expect(await payOrder(order, ctx)).toEqual({ paid: false });
});

test('mock mode calls mock-pay', async () => {
  const api = mockApi({ 'POST /payments/mock-pay': { bookingId: 'b', state: 'requested' } });
  expect(await payOrder({ ...order, mode: 'mock', keyId: null }, ctx)).toEqual({ paid: true });
  expect(api.called('POST /payments/mock-pay')).toHaveLength(1);
});
