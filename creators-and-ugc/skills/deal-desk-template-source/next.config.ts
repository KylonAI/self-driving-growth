import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

function localIpv4DevOrigins() {
  const origins = new Set<string>();
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (!address.internal && address.family === "IPv4") {
        origins.add(address.address);
      }
    }
  }
  return [...origins];
}

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Link", value: '</llms.txt>; rel="describedby"' }] }];
  },
  // Next dev blocks LAN hosts unless they are explicitly allowed.
  allowedDevOrigins: localIpv4DevOrigins(),
  typedRoutes: true,
  // Type checking runs in `pnpm validate:push` before every push. Skipping it
  // here keeps each preview build from repeating it.
  typescript: { ignoreBuildErrors: true },
  // Do not set X-Frame-Options: DENY or CSP frame-ancestors 'none'.
  // Kylon previews run in an iframe.
};

export default nextConfig;
