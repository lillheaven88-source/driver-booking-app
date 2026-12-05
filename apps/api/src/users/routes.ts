import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import { forbidden } from '../lib/errors.ts';
import { sendPhoneOtp, verifyPhoneOtp } from './phone.ts';

export const requireVerifiedPhone: preHandlerHookHandler = async (req) => {
  if (!req.user?.phoneVerified) throw forbidden('phone_unverified');
};

export function userRoutes(app: FastifyInstance, deps: Deps) {
  const pre = requireRole('customer', 'driver');
  app.post('/me/phone/send', { preHandler: pre }, async (req) => {
    const { phone } = z.object({ phone: z.string() }).parse(req.body);
    await sendPhoneOtp(deps, me(req).id, phone);
    return { ok: true };
  });
  app.post('/me/phone/verify', { preHandler: pre }, async (req) => {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    verifyPhoneOtp(deps, me(req).id, code);
    return { ok: true };
  });
}
