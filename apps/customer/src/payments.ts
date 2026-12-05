import { api, APP_NAME } from '@dilber/web-kit';
import type { OrderInfo } from './types.ts';

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCtor = new (opts: Record<string, unknown>) => { open(): void; on(ev: string, fn: (r: unknown) => void): void };

declare global {
  interface Window {
    Razorpay?: RazorpayCtor;
  }
}

let scriptPromise: Promise<void> | null = null;
function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load Razorpay'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/** Collects payment for an order: Razorpay Checkout in production, the mock endpoint in development. */
export async function payOrder(order: OrderInfo, ctx: { name: string; email: string; phone: string | null }): Promise<{ paid: boolean }> {
  if (order.mode === 'mock') {
    await api('/payments/mock-pay', { method: 'POST', body: { orderId: order.orderId } });
    return { paid: true };
  }
  await loadCheckout();
  const Razorpay = window.Razorpay!;
  const response = await new Promise<RazorpayResponse | null>((resolve) => {
    const rp = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amountPaise,
      currency: 'INR',
      name: APP_NAME,
      prefill: { name: ctx.name, email: ctx.email, contact: ctx.phone ?? undefined },
      theme: { color: '#c2522d' },
      handler: (r: RazorpayResponse) => resolve(r),
      modal: { ondismiss: () => resolve(null) },
    });
    rp.on('payment.failed', () => undefined); // checkout shows its own retry UI
    rp.open();
  });
  if (!response) return { paid: false };
  await api('/payments/verify', {
    method: 'POST',
    body: { orderId: response.razorpay_order_id, paymentId: response.razorpay_payment_id, signature: response.razorpay_signature },
  });
  return { paid: true };
}
