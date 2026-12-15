import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = "http://127.0.0.1:4310";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "localhost",
    port: 5173,
    // Keep the Host header the server expects (127.0.0.1:4310) so its DNS-rebinding guard accepts dev requests.
    proxy: { "/api": { target: api, changeOrigin: true }, "/files": { target: api, changeOrigin: true } },
  },
});
