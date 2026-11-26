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
  async rewrites() {
    // Docker: INTERNAL_API_URL (container to container), fixed at BUILD time. Local: NEXT_PUBLIC_API_URL.
    const apiUrl =
      process.env.NODE_ENV === 'production'
        ? process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL
        : process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

    if (!apiUrl) return [];

    return [
      { source: '/api/:path*', destination: `${apiUrl}/api/:path*` },
      // Uploads (GPX tracks, images): /uploads/files/... → backend /files/... In pre/pro Traefik
      // sends /uploads/* to the static-files nginx first (docs/deployment/STATIC_FILES.md);
      // this rewrite is the fallback and the dev path.
      { source: '/uploads/:path*', destination: `${apiUrl}/:path*` },
    ];
  },
};

module.exports = withNextIntl(nextConfig);
