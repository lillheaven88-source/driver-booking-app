import type { FastifyInstance } from 'fastify';
import type { Deps } from './app.ts';
import { devToolsEnabled } from './config.ts';

export function configRoutes(app: FastifyInstance, deps: Deps) {
  app.get('/config/public', async () => ({
    googleClientId: deps.config.googleClientId,
    devTools: devToolsEnabled(deps.config, deps.payments.mode),
    paymentsMode: deps.payments.mode,
    razorpayKeyId: deps.payments.keyId,
  }));
}
