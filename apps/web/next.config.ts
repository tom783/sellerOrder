import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@sellerorder/contracts", "@sellerorder/db", "@sellerorder/server"],
};

export default nextConfig;
