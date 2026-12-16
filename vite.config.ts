import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 3000,
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    tanstackStart({
      serverFns: {
        generateFunctionId: ({ functionName }) =>
          functionName.startsWith('convertShare') ? 'convertShare' : undefined,
      },
    }),
    viteReact(),
    tailwindcss(),
    nitro({
      traceDeps: ['playwright-core', '@sparticuz/chromium'],
      vercel: {
        functions: {
          maxDuration: 60,
        },
      },
    }),
  ],
})
