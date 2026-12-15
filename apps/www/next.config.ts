import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  serverExternalPackages: ['pino', 'pino-pretty', '@hux/logger'],
  experimental: {
    // forbidden() and unauthorized(), with app/forbidden.tsx and app/unauthorized.tsx
    authInterrupts: true,
  },
  turbopack: {
    rules: {
      '*.svg': [
        // SVGs under public/icons import as React components through SVGR, unless imported as *.svg?url
        {
          condition: { all: [{ path: /public\/icons\/.*\.svg$/ }, { not: { query: /url/ } }] },
          loaders: ['@svgr/webpack'],
          as: '*.js',
        },
        // *.svg?url imports the file's URL
        {
          condition: { query: /url/ },
          type: 'asset',
        },
      ],
    },
  },
}

export default nextConfig
