import { OAuth2Client } from 'google-auth-library';

export type GoogleIdentity = { sub: string; email: string; name: string; picture: string | null };

export interface GoogleVerifier {
  verify(idToken: string): Promise<GoogleIdentity>;
}

export function createGoogleVerifier(clientId: string | null): GoogleVerifier {
  const client = new OAuth2Client(clientId ?? undefined);
  return {
    async verify(idToken) {
      if (!clientId) throw new Error('GOOGLE_CLIENT_ID not configured');
      const ticket = await client.verifyIdToken({ idToken, audience: clientId });
      const p = ticket.getPayload();
      if (!p?.sub || !p.email || !p.email_verified) throw new Error('invalid google token');
      return { sub: p.sub, email: p.email, name: p.name ?? p.email, picture: p.picture ?? null };
    },
  };
}
