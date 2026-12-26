import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// In development, /api requests are forwarded to the backend, so the browser sees one origin (no CORS needed).
// host:true lets you open the site from your phone on the same wifi.
// `npm run dev:https` serves a self-signed https page: phones only allow the camera on https, so use it to test the QR scanner.
export default defineConfig({
  plugins: [react(), tailwindcss(), ...(process.env.HTTPS ? [basicSsl()] : [])],
  server: { host: true, port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
