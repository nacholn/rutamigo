import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getAllowedOriginsFromEnv, resolveAllowedOrigin } from '@/lib/cors';

const ALLOWED_ORIGINS = getAllowedOriginsFromEnv();
const DOMAIN = process.env.DOMAIN || '';

const ALLOW_METHODS = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
const ALLOW_HEADERS = 'Content-Type, Authorization';

/** CORS for /api/*. The web and the admin normally call through their own /api rewrite. */
export function middleware(req: NextRequest) {
  const allowed = resolveAllowedOrigin(req.headers.get('origin'), ALLOWED_ORIGINS, DOMAIN);

  const res =
    req.method === 'OPTIONS' ? new NextResponse(null, { status: 204 }) : NextResponse.next();

  if (allowed) {
    res.headers.set('Access-Control-Allow-Origin', allowed);
    if (allowed !== '*') res.headers.set('Vary', 'Origin');
  }
  res.headers.set('Access-Control-Allow-Methods', ALLOW_METHODS);
  res.headers.set('Access-Control-Allow-Headers', ALLOW_HEADERS);
  if (req.method === 'OPTIONS') res.headers.set('Access-Control-Max-Age', '86400');

  return res;
}

export const config = {
  matcher: ['/api/:path*'],
};
