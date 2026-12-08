import { defineConfig } from "vite";
export default defineConfig({ root: __dirname, server: { port: 5199, fs: { allow: ["../../.."] } }, optimizeDeps: { exclude: ["@tanstack/browser-db-sqlite-persistence"] } });
