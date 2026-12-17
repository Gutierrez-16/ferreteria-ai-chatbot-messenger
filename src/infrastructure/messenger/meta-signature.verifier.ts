import crypto from 'node:crypto';

/**
 * Utilidad criptográfica para firmar y verificar encabezados y tokens de Meta Messenger
 * en tiempo constante (crypto.timingSafeEqual) para mitigar timing attacks.
 */
export class MetaSignatureVerifier {
  static sign(rawBody: Buffer | string, appSecret: string): string {
    const buffer = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
    const digest = crypto.createHmac('sha256', appSecret).update(buffer).digest('hex');
    return `sha256=${digest}`;
  }

  static verify(
    rawBody: Buffer | undefined,
    signatureHeader: string | undefined,
    appSecret: string
  ): boolean {
    if (!rawBody || !signatureHeader || !appSecret) return false;
    if (!signatureHeader.startsWith('sha256=')) return false;

    const expected = Buffer.from(MetaSignatureVerifier.sign(rawBody, appSecret), 'utf8');
    const received = Buffer.from(signatureHeader, 'utf8');

    if (expected.length !== received.length) {
      return false;
    }

    return crypto.timingSafeEqual(expected, received);
  }

  static verifyToken(receivedToken: string | undefined, expectedToken: string): boolean {
    if (!receivedToken || !expectedToken) return false;
    const a = Buffer.from(receivedToken, 'utf8');
    const b = Buffer.from(expectedToken, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}
