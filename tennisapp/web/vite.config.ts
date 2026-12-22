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
        runtimeCaching: [{ urlPattern: /\/ears\//, handler: "CacheFirst", options: {
          cacheName: "ears", expiration: { maxEntries: 8 },
          // A missing file can come back as the app's own page; keeping that would break listening for good.
          plugins: [{ cacheWillUpdate: async ({ response }) => (response.status === 200 && !response.headers.get("content-type")?.includes("html") ? response : null) }],
        } }],
      },
    }),
  ],
  test: { include: ["test/**/*.test.ts"] },
});
