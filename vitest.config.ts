import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
const p = (s: string) => fileURLToPath(new URL(s, import.meta.url));
export default defineConfig({
  resolve: {
    alias: {
      '@scribex/core': p('./packages/core/src/index.ts'),
      '@scribex/layout': p('./packages/layout/src/index.ts'),
      '@scribex/render-svg': p('./packages/render-svg/src/index.ts'),
      '@scribex/web': p('./packages/web/src/index.ts'),
      '@scribex/excalidraw': p('./packages/excalidraw/src/index.ts'),
      '@scribex/react': p('./packages/react/src/index.tsx'),
      '@scribex/cloudflare/toolkit': p('./packages/cloudflare/src/toolkit.ts'),
      // The site worker re-exports DiagramDO, which imports this Workers-only module.
      'cloudflare:workers': p('./packages/cloudflare/test/workers-stub.ts'),
    },
  },
  test: { include: ['packages/*/test/**/*.test.ts', 'packages/*/test/**/*.test.tsx'] },
});
