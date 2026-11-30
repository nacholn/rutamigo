const createNextIntlPlugin = require('next-intl/plugin');
const withNextIntl = createNextIntlPlugin('./src/i18n.ts');
const { version } = require('./package.json');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  transpilePackages: ['@rutamigo/config', '@rutamigo/ui'],
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/**' },
      { protocol: 'http', hostname: 'localhost', port: '3001', pathname: '/images/**' },
    ],
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
  },
  async headers() {
    return [
      // The Web Push service worker (docs/features/FEATURE_PUSH.md): always revalidated so a
      // fix reaches every browser on its next visit; scope = the whole site.
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
  async rewrites() {
    // Docker: INTERNAL_API_URL (container to container), fixed at BUILD time. Local: NEXT_PUBLIC_API_URL.
    const apiUrl =
      process.env.NODE_ENV === 'production'
        ? process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL
        : process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

    if (!apiUrl) return [];

    return [
      { source: '/api/:path*', destination: `${apiUrl}/api/:path*` },
      // Uploads (images, GPX tracks), development only: /uploads/images/... → backend
      // /images/... (served from apps/backend/public). In PRE/PRO Traefik routes /uploads/* of
      // this host to the ra-static-files nginx and Next never sees it; there is no fallback
      // (docs/deployment/STATIC_FILES.md).
      ...(process.env.NODE_ENV !== 'production'
        ? [{ source: '/uploads/:path*', destination: `${apiUrl}/:path*` }]
        : []),
    ];
  },
};

module.exports = withNextIntl(nextConfig);
