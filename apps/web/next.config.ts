import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  transpilePackages: ['@atp/api-client', '@atp/types', '@atp/ui-tokens'],
};

export default nextConfig;
