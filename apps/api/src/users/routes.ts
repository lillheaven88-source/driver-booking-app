import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import { devToolsEnabled } from '../config.ts';
import { forbidden } from '../lib/errors.ts';
import { sendPhoneOtp, verifyPhoneOtp } from './phone.ts';

export const requireVerifiedPhone: preHandlerHookHandler = async (req) => {
  if (!req.user?.phoneVerified) throw forbidden('phone_unverified');
};

export function userRoutes(app: FastifyInstance, deps: Deps) {
  const pre = requireRole('customer', 'driver');
  app.post('/me/phone/send', { preHandler: pre }, async (req) => {
    const { phone } = z.object({ phone: z.string() }).parse(req.body);
    const code = await sendPhoneOtp(deps, me(req).id, phone);
    // Test mode only (no real SMS): hand the code back so the screen can show it.
    return devToolsEnabled(deps.config, deps.payments.mode) ? { ok: true, testCode: code } : { ok: true };
  });
  app.post('/me/phone/verify', { preHandler: pre }, async (req) => {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    verifyPhoneOtp(deps, me(req).id, code);
    return { ok: true };
  });
}
