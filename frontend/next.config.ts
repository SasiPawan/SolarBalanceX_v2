import type { NextConfig } from "next";

// The Python API (SolarBalanceX/api.py) runs on port 8000 by default.
// Requests to /api/* from the browser are proxied there, so no CORS setup is needed.
const API_URL = process.env.SBX_API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
