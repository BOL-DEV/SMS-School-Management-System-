import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@bolxolve/contracts", "@bolxolve/utils"],
};

export default nextConfig;
