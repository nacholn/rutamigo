/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@rutamigo/config', '@rutamigo/ui'],
  output: 'standalone',
  async rewrites() {
    // The admin calls /api/webadmin/* on its own origin; Next forwards it to the backend.
    const apiUrl =
      process.env.NODE_ENV === 'production'
        ? process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL
        : process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
    if (!apiUrl) return [];
    return [
      { source: '/api/webadmin/:path*', destination: `${apiUrl}/api/webadmin/:path*` },
      // Uploaded images (group main images and galleries, avatars, meetup photos), development
      // only: same as the web. In PRE/PRO Traefik routes /uploads/* of the admin host to the
      // ra-static-files nginx (docs/deployment/STATIC_FILES.md).
      ...(process.env.NODE_ENV !== 'production'
        ? [{ source: '/uploads/:path*', destination: `${apiUrl}/:path*` }]
        : []),
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
