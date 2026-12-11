// The browser only talks to this origin; /api is proxied to the Nest API so the session cookie stays first-party.
const API_URL = process.env.API_URL || 'http://localhost:4100';

/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
