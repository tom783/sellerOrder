import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }];
  },
  output: "standalone",
  transpilePackages: ["@sellerorder/contracts", "@sellerorder/db", "@sellerorder/server"],
};

export default nextConfig;
