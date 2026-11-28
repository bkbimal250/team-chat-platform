import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Preserve the exact Django resource paths forwarded through the Gateway.
  skipTrailingSlashRedirect: true,
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.experiments = {
        ...config.experiments,
        asyncWebAssembly: true,
      };
    }
    return config;
  },
};

export default nextConfig;
