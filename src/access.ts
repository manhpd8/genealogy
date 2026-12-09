import { verifyWithJwks } from 'hono/jwt';

export type AccessSettings = {
  ACCESS_HOST?: string;
  ACCESS_TEAM?: string;
  ACCESS_AUD?: string;
  LOCAL_DEV?: string;
};

export async function canAccess(request: Request, settings: AccessSettings) {
  const hostname = new URL(request.url).hostname;
  const { ACCESS_HOST, ACCESS_TEAM, ACCESS_AUD, LOCAL_DEV } = settings;
  if (LOCAL_DEV === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    return true;
  }
  if (!ACCESS_HOST || hostname !== ACCESS_HOST || !ACCESS_AUD ||
      !ACCESS_TEAM || !/^[a-z0-9-]+$/.test(ACCESS_TEAM)) return false;

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return false;
  const issuer = `https://${ACCESS_TEAM}.cloudflareaccess.com`;
  try {
    const claims = await verifyWithJwks(token, {
      jwks_uri: issuer + '/cdn-cgi/access/certs',
      allowedAlgorithms: ['RS256'],
      verification: { iss: issuer, aud: ACCESS_AUD },
    }, { cf: { cacheTtl: 300 } });
    return typeof claims.exp === 'number' && typeof claims.sub === 'string' && claims.sub.length > 0;
  } catch {
    return false;
  }
}
