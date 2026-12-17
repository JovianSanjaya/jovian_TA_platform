import { defineConfig } from 'vite';
export default defineConfig({ define: { __VERCEL__: JSON.stringify(process.env.VITE_HOSTED === '1') }, server: { host: '0.0.0.0', port: 5173, proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true }, '/uploads': 'http://localhost:3000' } }, build: { outDir: 'dist' } });
