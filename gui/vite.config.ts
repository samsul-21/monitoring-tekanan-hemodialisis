import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'


function figmaAssetResolver() {
  return {
    name: 'figma-asset-resolver',
    resolveId(id) {
      if (id.startsWith('figma:asset/')) {
        const filename = id.replace('figma:asset/', '')
        return path.resolve(__dirname, 'src/assets', filename)
      }
    },
  }
}

// Figma Make exports pin versions inside import specifiers, e.g.
// `@radix-ui/react-slot@1.1.2` or `class-variance-authority@0.7.1`.
// Strip the trailing `@version` so the bare package name resolves normally.
function stripVersionedImports() {
  const VERSIONED = /^(@?[^@]+)@\d[^@]*$/
  return {
    name: 'strip-versioned-imports',
    enforce: 'pre' as const,
    async resolveId(id: string, importer: string | undefined, options: any) {
      const m = id.match(VERSIONED)
      if (!m || m[1] === id) return null
      const resolved = await this.resolve(m[1], importer, {
        skipSelf: true,
        ...options,
      })
      return resolved
    },
  }
}

export default defineConfig({
  // Path relatif agar build bisa di-host di GitHub Pages (subfolder repo)
  base: './',
  plugins: [
    stripVersionedImports(),
    figmaAssetResolver(),
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@/styles': path.resolve(__dirname, './src/styles'),
      '@': path.resolve(__dirname, './src/app'),
    },
  },
})
