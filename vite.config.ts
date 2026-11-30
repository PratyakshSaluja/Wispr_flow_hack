import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, /api goes to the small Node server (npm start) so the same paths work.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
