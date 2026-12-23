import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

/** Files that production builds replace with a smaller version. Dev and tests keep the originals. */
function buildReplacements(mode: string) {
  const env = {...loadEnv(mode, __dirname, 'VITE_'), ...process.env};
  const usesMockApi = Boolean(env.VITE_USE_MOCK_API || env.VITE_MOCK_API);
  const src = (file: string) => path.resolve(__dirname, 'src', file);
  const replacements = [
    {from: './eagerCatalogs', importer: src('i18n/registry.ts'), to: src('i18n/eagerCatalogs.build.ts')},
    ...(usesMockApi
      ? []
      : [{from: './mock', importer: src('data/api/index.ts'), to: src('data/api/mock.build.ts')}]),
  ];
  return {
    name: 'laras-build-replacements',
    apply: 'build' as const,
    enforce: 'pre' as const,
    resolveId(source: string, importer?: string) {
      const match = replacements.find((r) => r.from === source && r.importer === importer);
      return match ? match.to : null;
    },
  };
}

export default defineConfig(({mode}) => {
  return {
    plugins: [
      buildReplacements(mode),
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
