import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // The old inventory page is gone. /api/inventory is untouched.
    return [{ source: "/inventory", destination: "/stock", permanent: false }];
  },
};

export default nextConfig;
