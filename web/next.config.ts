import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // The Docker image (web/Dockerfile) runs the standalone server.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
};

export default config;
