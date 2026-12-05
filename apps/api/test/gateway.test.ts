import { createHmac } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { createGateway } from '../src/payments/gateway.ts';
import { MockGateway } from '../src/payments/mock.ts';
import { RazorpayGateway } from '../src/payments/razorpay.ts';
import { testConfig } from './helpers.ts';

describe('payment gateway', () => {
  const rp = new RazorpayGateway('rzp_test_key', 'secret123', 'whsec');

  test('razorpay checkout signature', () => {
    const sig = createHmac('sha256', 'secret123').update('order_1|pay_1').digest('hex');
    expect(rp.verifyCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: sig })).toBe(true);
    expect(rp.verifyCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_2', signature: sig })).toBe(false);
    expect(rp.verifyCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: 'short' })).toBe(false);
  });

  test('razorpay webhook signature', () => {
    const body = '{"event":"payment.captured"}';
    const sig = createHmac('sha256', 'whsec').update(body).digest('hex');
    expect(rp.verifyWebhook(body, sig)).toBe(true);
    expect(rp.verifyWebhook(body + ' ', sig)).toBe(false);
  });

  test('mock gateway when no keys, in development', () => {
    const g = createGateway(testConfig({ nodeEnv: 'development' }));
    expect(g.mode).toBe('mock');
  });

  test('razorpay gateway when keys are set', () => {
    const g = createGateway(testConfig({ razorpayKeyId: 'k', razorpayKeySecret: 's', razorpayWebhookSecret: 'w' }));
    expect(g.mode).toBe('razorpay');
    expect(g.keyId).toBe('k');
  });

  test('production without keys throws', () => {
    expect(() => createGateway(testConfig({ nodeEnv: 'production' }))).toThrow(/RAZORPAY/);
  });

  test('mock gateway records orders and refunds', async () => {
    const g = new MockGateway();
    const { orderId } = await g.createOrder(40000, 'r1');
    expect(orderId).toMatch(/^order_mock_/);
    expect(g.verifyCheckoutSignature({ orderId, paymentId: 'p', signature: 'mock_sig' })).toBe(true);
    await g.refund('pay_1', 40000);
    expect(g.refunds).toEqual([{ paymentId: 'pay_1', amountPaise: 40000 }]);
  });
});
