import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Ports come from, in order: environment variables (CLIENT_PORT / API_PORT), then ../server/.env
 * (PORT is the API, the port inside CLIENT_URL is this dev server), then the defaults 5174 / 4001.
 * So editing server/.env is all it takes to move the whole app to other ports.
 */
function readServerEnv() {
  try {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server/.env');
    const values = {};
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z_]+)\s*=\s*([^#\s]*)/);
      if (match) values[match[1]] = match[2];
    }
    return values;
  } catch {
    return {};
  }
}

const serverEnv = readServerEnv();
const portOf = (url) => { try { return Number(new URL(url).port) || undefined; } catch { return undefined; } };

const clientPort = Number(process.env.CLIENT_PORT) || portOf(serverEnv.CLIENT_URL) || 5174;
const apiPort = Number(process.env.API_PORT) || Number(serverEnv.PORT) || 4001;

export default defineConfig({
  plugins: [react()],
  server: {
    port: clientPort,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://localhost:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
});
