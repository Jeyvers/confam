import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import appConfig from "../shared/app.config.json";

const logo = readFileSync(resolve(__dirname, "../shared/brand/logo.svg"), "utf8");

// Name, favicon and web manifest all come from shared/ so a rename is one edit.
const brand = (): Plugin => ({
  name: "brand",
  configureServer(server) {
    server.middlewares.use("/logo.svg", (_req, res) => { res.setHeader("Content-Type", "image/svg+xml"); res.end(logo); });
  },
  transformIndexHtml: (html) => html.replaceAll("__APP_NAME__", appConfig.appName).replaceAll("__TAGLINE__", appConfig.tagline),
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "logo.svg", source: logo });
    this.emitFile({
      type: "asset",
      fileName: "manifest.webmanifest",
      source: JSON.stringify({
        name: appConfig.appName, short_name: appConfig.appName, description: appConfig.tagline,
        start_url: "/", display: "standalone", background_color: "#F4F5F9", theme_color: "#3D35E6",
        icons: [{ src: "/logo.svg", sizes: "any", type: "image/svg+xml" }],
      }),
    });
  },
});

// Offline support for the airplane-mode demo: a service worker that precaches the
// built app shell. Same-origin only; Firebase/Google calls are never cached.
const serviceWorker = (): Plugin => ({
  name: "service-worker",
  apply: "build",
  generateBundle(_opts, bundle) {
    const files = ["/", ...Object.keys(bundle).map((f) => "/" + f), "/logo.svg", "/manifest.webmanifest"];
    const version = Date.now().toString(36);
    this.emitFile({
      type: "asset",
      fileName: "sw.js",
      source: `const CACHE = "app-${version}";
const FILES = ${JSON.stringify([...new Set(files)])};
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).catch(() => caches.match("/")));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
`,
    });
  },
});

export default defineConfig({
  plugins: [brand(), serviceWorker()],
  server: { port: 5173 },
  build: { target: "es2022" },
});
