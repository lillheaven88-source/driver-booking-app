import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps, Services } from '../app.ts';
import { requireRole } from '../auth/plugin.ts';
import { devToolsEnabled } from '../config.ts';
import { badRequest, notFound } from '../lib/errors.ts';

const VerifyBody = z.object({ orderId: z.string(), paymentId: z.string(), signature: z.string() });

export function paymentRoutes(app: FastifyInstance, deps: Deps, services: Services) {
  app.post('/payments/verify', { preHandler: requireRole('customer') }, async (req) => {
    const b = VerifyBody.parse(req.body);
    if (!deps.payments.verifyCheckoutSignature(b)) throw badRequest('invalid_signature');
    const booking = await services.bookings.confirmPayment(b.orderId, b.paymentId);
    return { bookingId: booking.id, state: booking.state };
  });

  app.post('/payments/webhook', async (req) => {
    const sig = String(req.headers['x-razorpay-signature'] ?? '');
    if (!deps.payments.verifyWebhook(req.rawBody ?? '', sig)) throw badRequest('invalid_signature');
    const body = req.body as { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string } } } };
    const entity = body?.payload?.payment?.entity;
    if (body?.event === 'payment.captured' && entity?.id && entity.order_id) {
      try {
        await services.bookings.confirmPayment(entity.order_id, entity.id);
      } catch (e) {
        // Unknown orders (e.g. other integrations) are acknowledged so Razorpay stops retrying.
        if (!(e instanceof Error && 'status' in e && (e as { status: number }).status === 404)) throw e;
      }
    }
    return { ok: true };
  });

  app.post('/payments/mock-pay', async (req) => {
    if (!devToolsEnabled(deps.config, deps.payments.mode)) throw notFound();
    const { orderId } = z.object({ orderId: z.string() }).parse(req.body);
    const n = (deps.db.prepare("SELECT count(*) AS n FROM payments WHERE status = 'captured'").get() as { n: number }).n;
    const booking = await services.bookings.confirmPayment(orderId, `pay_mock_${n + 1}`);
    return { bookingId: booking.id, state: booking.state };
  });
}
