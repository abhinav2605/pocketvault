import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import type { Plugin } from "vite";
import {
  copyFileSync,
  createReadStream,
  mkdirSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const enginePath = resolve(projectRoot, "node_modules/tesseract.js-core");
const workerPath = resolve(projectRoot, "node_modules/tesseract.js/dist");
const ocrVersion = JSON.parse(
  readFileSync(
    resolve(projectRoot, "node_modules/tesseract.js/package.json"),
    "utf8",
  ),
).version;
const engineVersion = JSON.parse(
  readFileSync(resolve(enginePath, "package.json"), "utf8"),
).version;
const ocrBase = `/ocr/${ocrVersion}-${engineVersion}/`;
const ocrAssets = new Map<string, string>([
  ["worker.min.js", resolve(workerPath, "worker.min.js")],
  ["worker.LICENSE.txt", resolve(workerPath, "worker.min.js.LICENSE.txt")],
  ["core.LICENSE", resolve(enginePath, "LICENSE")],
  [
    "eng.traineddata.gz",
    resolve(
      projectRoot,
      "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    ),
  ],
]);
for (const filename of readdirSync(enginePath)) {
  if (filename.includes("lstm") && /\.(js|wasm)$/.test(filename))
    ocrAssets.set(filename, resolve(enginePath, filename));
}

function localOcrAssets(): Plugin {
  let outputDirectory = "";
  return {
    name: "local-card-ocr-assets",
    configResolved(config) {
      outputDirectory = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? "").split("?")[0];
        if (!path.startsWith(ocrBase)) return next();
        const asset = ocrAssets.get(path.slice(ocrBase.length));
        if (!asset) return next();
        response.setHeader(
          "Content-Type",
          path.endsWith(".js")
            ? "text/javascript"
            : path.endsWith(".wasm")
              ? "application/wasm"
              : "application/octet-stream",
        );
        createReadStream(asset)
          .on("error", () => {
            response.statusCode = 500;
            response.end();
          })
          .pipe(response);
      });
    },
    closeBundle() {
      const directory = resolve(outputDirectory, ocrBase.slice(1));
      mkdirSync(directory, { recursive: true });
      for (const [filename, source] of ocrAssets)
        copyFileSync(source, resolve(directory, filename));
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  build: { assetsInlineLimit: 0 },
  define: { __OCR_ASSET_BASE__: JSON.stringify(ocrBase) },
  plugins: [
    react(),
    localOcrAssets(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Pocket Vault",
        short_name: "Pocket Vault",
        description: "Your encrypted cards, available across your devices.",
        theme_color: "#2c6248",
        background_color: "#fafbf9",
        display: "standalone",
        start_url: "/",
        icons: [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,woff2,png,svg}"],
        globIgnores: ["**/ocr/**"],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith("/ocr/"),
            handler: "CacheFirst",
            options: {
              cacheName: "pocket-vault-ocr-assets-v1",
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 16, maxAgeSeconds: 2_592_000 },
            },
          },
        ],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/auth\//, /^\/rest\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
