import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  outputFileTracingRoot: path.join(__dirname, '../../'),
  transpilePackages: ['@atp/api-client', '@atp/types', '@atp/ui-tokens'],
};

export default nextConfig;
