import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'standalone',
  serverExternalPackages: ['better-sqlite3'],
  outputFileTracingExcludes: {
    '*': ['data/recommendarr.db-shm', 'data/recommendarr.db-wal'],
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
