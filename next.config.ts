import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["better-sqlite3", "unpdf"],
  reactStrictMode: true,
};

export default nextConfig;
