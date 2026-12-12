import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  // GitHub Pages 配下（https://<user>.github.io/<repo>/）でアセットを解決できるよう
  // リポジトリ名を base に指定する。ローカル開発ではルート直下になるよう上書きする。
  base: mode === 'gh-pages' ? '/riscv-simulator/' : '/',
  plugins: [react()],
  server: {
    port: 5173,
  },
}));