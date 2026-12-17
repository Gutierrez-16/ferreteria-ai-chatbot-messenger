import crypto from 'node:crypto';

export interface SignedJwtPayload {
  readonly sub: number;
  readonly username: string;
  readonly jti: string;
  readonly iat: number;
  readonly exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

/**
 * Implementación limpia y sin dependencias externas de JWT firmado con HMAC-SHA256 (HS256)
 * y verificación en tiempo constante (crypto.timingSafeEqual).
 */
export class Hs256JwtSigner {
  static sign(payload: SignedJwtPayload, secret: string): string {
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${header}.${body}`;
    const sig = crypto.createHmac('sha256', secret).update(signingInput, 'utf8').digest();
    return `${signingInput}.${base64UrlEncode(sig)}`;
  }

  static verify(token: string, secret: string): SignedJwtPayload | null {
    if (!token || !secret) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts as [string, string, string];

    try {
      const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
        alg?: string;
        typ?: string;
      };
      if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;

      const expectedSig = crypto
        .createHmac('sha256', secret)
        .update(`${headerB64}.${payloadB64}`, 'utf8')
        .digest();
      const receivedSig = base64UrlDecode(sigB64);

      if (expectedSig.length !== receivedSig.length) return null;
      if (!crypto.timingSafeEqual(expectedSig, receivedSig)) return null;

      const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as Partial<SignedJwtPayload>;
      if (
        typeof payload.sub !== 'number' ||
        typeof payload.username !== 'string' ||
        typeof payload.jti !== 'string' ||
        typeof payload.iat !== 'number' ||
        typeof payload.exp !== 'number'
      ) {
        return null;
      }

      const nowSec = Math.floor(Date.now() / 1000);
      if (payload.exp <= nowSec) return null;

      return payload as SignedJwtPayload;
    } catch {
      return null;
    }
  }
}
