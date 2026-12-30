import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  // Относительные пути — сборка работает и на GitHub Pages (/black-hole-simulation/),
  // и при открытии dist/index.html напрямую с диска.
  base: "./",
  plugins: [react(), tailwindcss(), viteSingleFile()],
  // dev-сервер: разрешаем туннельные хосты песочницы/прокси (на сборку не влияет)
  server: {
    host: true,
    allowedHosts: [".e2b.app"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
