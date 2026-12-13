import { defineConfig } from 'vite';
import pyodideAssets from 'crypto-lab-hidden-bit/vite-pyodide';
import pythonKit from 'crypto-lab-hidden-bit/vite-python-kit';

export default defineConfig({
  base: '/crypto-lab-bitcoin-wallet/',
  plugins: [
    pyodideAssets(),
    pythonKit({ fileName: 'bitcoin-wallet-python-kit.zip', prefix: 'bitcoin-wallet-python-kit' }),
  ],
  build: {
    sourcemap: true,
    target: 'es2022',
    rollupOptions: { input: { index: 'index.html' } },
  },
});
