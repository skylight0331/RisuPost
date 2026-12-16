import { defineConfig } from "vite";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import wasm from "vite-plugin-wasm";
import strip from '@rollup/plugin-strip';
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'fs';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));
// RisuPost's own version (the installers' version); package.json stays PocketRisu's.
const risupostVersion = JSON.parse(readFileSync('./src-tauri/tauri.conf.json', 'utf-8')).version;

// https://vitejs.dev/config/
export default defineConfig(({command, mode}) => {
  return {
    define: {
      '__APP_VERSION__': JSON.stringify(pkg.version),
      // Display only (home screen, error report header); nothing compares it.
      '__RISUPOST_VERSION__': JSON.stringify(risupostVersion),
      // Ships the Yumi Provider Manager plugin (no license stated, off by default): src/ts/plugins/bundled/SOURCE.txt
      '__RISUPOST_BUNDLE_YUMI__': JSON.stringify(process.env.RISUPOST_BUNDLE_YUMI === '1'),
    },
    plugins: [
      process.env.VITE_RISUPOST_STANDALONE === '1' && {
        name: 'risupost-standalone',
        transformIndexHtml: {
          order: 'pre',
          handler: html => html.replace('src="/src/main.ts"', 'src="/src/web-entry.ts"')
            .replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" /><meta name="referrer" content="no-referrer"><meta name="apple-mobile-web-app-capable" content="yes">')
            .replace(' crossorigin="use-credentials"', '')
        },
      },
      {
        name: 'risupost-package-version',
        apply: 'build',
        transformIndexHtml() {
          return [{ tag: 'meta', attrs: { name: 'risupost-version', content: risupostVersion }, injectTo: 'head' }]
        },
      },
      svelte({
        preprocess: vitePreprocess(),
        onwarn: (warning, handler) => {
          // disable a11y warnings
          if (warning.code.startsWith("a11y-")) return;
          handler(warning);
        },
      }),
      tailwindcss(),
      wasm(),
      command === 'build' ? strip({
        include: '**/*.(mjs|js|svelte|ts)',
        functions: ['console.log', 'console.debug', 'console.table', 'assert.*'],
      }) : null
    ],

    // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
    // prevent vite from obscuring rust errors
    clearScreen: false,
    // tauri expects a fixed port, fail if that port is not available
    server: {
      host: '0.0.0.0', // listen on all addresses
      port: 5174,
      strictPort: true,
      // hmr: false,
    },
    // to make use of `TAURI_ENV_DEBUG` and other env variables
    // https://v2.tauri.app/reference/environment-variables/
    envPrefix: ["VITE_", "TAURI_"],
    build: {
      target:'baseline-widely-available',
      // don't minify for debug builds
      minify: process.env.TAURI_ENV_DEBUG === 'true' ? false : 'oxc',
      // produce sourcemaps for debug builds
      sourcemap: process.env.TAURI_ENV_DEBUG === 'true',
      chunkSizeWarningLimit: 2000,
    },
    
    optimizeDeps:{
      exclude: [
        "@browsermt/bergamot-translator"
      ],
      needsInterop:[
        "@mlc-ai/web-tokenizers"
      ]
    },

    resolve:{
      alias:{
        'src':'/src',
        '$lib':'/src/lib',
        // ORT's WASM-only entry resolves these two files by name at runtime.
        // Let Vite fingerprint them and serve them from this build's own base.
        'ort-dist': fileURLToPath(new URL('.', import.meta.resolve('onnxruntime-web/wasm'))),
      }
    },
    worker: {
      format: 'es'
    }
}
});
