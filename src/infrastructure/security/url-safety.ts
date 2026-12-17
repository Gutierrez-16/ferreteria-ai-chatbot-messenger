import dns from 'node:dns/promises';
import net from 'node:net';
import { ValidationError } from '../../domain/errors/domain-error.js';

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase();
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIpv4(mapped);
    return true;
  }
  const firstHex = ip.split(':')[0] || '';
  const firstVal = Number.parseInt(firstHex, 16);
  if (Number.isNaN(firstVal)) return true;
  if ((firstVal & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((firstVal & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstVal & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrReservedIpv4(ip);
  if (version === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

/**
 * Defensa SSRF: permite exclusivamente URLs HTTPS públicas sin credenciales embebidas
 * y bloquea IPs privadas, loopback, link-local y endpoints de metadata cloud tras resolver DNS.
 */
export async function assertSafeExternalHttpsUrl(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError('URL base inválida. Debe ser una URL HTTPS pública válida.');
  }

  if (parsed.protocol !== 'https:') {
    throw new ValidationError('Por seguridad, la URL base externa debe usar protocolo HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError('La URL base no puede contener credenciales embebidas.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new ValidationError('Host interno o local no permitido para URL base externa.');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new ValidationError('Dirección IP privada o reservada no permitida (protección SSRF).');
    }
    return parsed.toString().replace(/\/+$/, '');
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new ValidationError('No se pudo resolver el dominio de la URL base externa.');
  }

  if (addresses.length === 0 || addresses.some((a) => isBlockedIp(a.address))) {
    throw new ValidationError('El dominio resuelve a una dirección privada o reservada no permitida.');
  }

  return parsed.toString().replace(/\/+$/, '');
}
