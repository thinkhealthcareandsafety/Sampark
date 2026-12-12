import type { NextConfig } from "next";

/**
 * Fully static build — no server, no paid services.
 * `npm run build` writes a self-contained site to /out that any free static host can serve
 * (Netlify, Cloudflare Pages, GitHub Pages, Vercel, or a claude.ai artifact).
 */
const nextConfig: NextConfig = {
  output: "export",
  // Relative asset URLs so the site works from any folder or sub-path.
  assetPrefix: "./",
  images: { unoptimized: true },
};

export default nextConfig;
