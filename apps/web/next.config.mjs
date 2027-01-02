import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const api = (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
// One id per build. Open tabs compare it with the server's (app/build-id) and offer a reload after a deploy,
// so people see new changes without clearing their cache (components/shell/update-banner.tsx).
// Set once on process.env so every build worker inlines the same id; it is also Next's own build id (.next/BUILD_ID).
if (!process.env.SAMPTREK_BUILD_ID) process.env.SAMPTREK_BUILD_ID = Date.now().toString(36);
const buildId = process.env.SAMPTREK_BUILD_ID;
const nextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  generateBuildId: async () => buildId,
  poweredByHeader: false,
  // The Docker image (apps/web/Dockerfile) sets NEXT_OUTPUT=standalone to get a small self-contained server.
  // `pnpm build` + `next start` (INSTALL.md) is unchanged.
  ...(process.env.NEXT_OUTPUT === 'standalone'
    ? { output: 'standalone', outputFileTracingRoot: join(dirname(fileURLToPath(import.meta.url)), '..', '..') }
    : {}),
  async rewrites() {
    return [
      // One-click opening from SampConnect's "My applications" (docs/SAMPCONNECT_OPEN.md): SampConnect form-POSTs to
      // this web address; the API checks the Origin, swaps the code and answers with the redirect and its cookie.
      { source: '/sampconnect/open', destination: `${api}/api/v1/sampconnect/open` },
      // Custom domains (docs/WHITE_LABEL.md) reach the API through the web server.
      ...(process.env.NEXT_PUBLIC_CUSTOM_DOMAINS === 'true' ? [{ source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` }] : []),
    ];
  },
};
export default nextConfig;
