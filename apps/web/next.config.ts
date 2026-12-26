import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@krikbuzz/shared"],
};

export default nextConfig;
