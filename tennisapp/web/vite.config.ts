import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
export default defineConfig({
  css: { postcss: { plugins: [] } },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Rally", short_name: "Rally", display: "standalone",
        background_color: "#0B0B0F", theme_color: "#0B0B0F", start_url: "/",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
      },
      workbox: { navigateFallback: "/index.html", navigateFallbackDenylist: [/^\/api\//, /^\/ears\//],
        // The listening model is 50 MB: fetched on the first tap, then kept, never pre-cached.
        globIgnores: ["ears/**"],
        runtimeCaching: [{ urlPattern: /\/ears\//, handler: "CacheFirst", options: { cacheName: "ears-v1", cacheableResponse: { statuses: [200] } } }],
      },
    }),
  ],
  test: { include: ["test/**/*.test.ts"] },
});
