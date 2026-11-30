import { defineConfig, loadEnv, type PluginOption } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { maintenanceTriage } from './dev/maintenance-triage'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ command, mode }) => {
  const plugins: PluginOption[] = [react()]
  if (command === 'serve' && mode !== 'test') {
    const key = process.env.ANTHROPIC_API_KEY ?? loadEnv(mode, root, 'ANTHROPIC_API_KEY').ANTHROPIC_API_KEY
    plugins.push(maintenanceTriage(key?.trim()))
  }
  return {
    root,
    plugins,
    server: {
      fs: {
        deny: [
          '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
          '.dev.vars', '.dev.vars.*',
        ],
      },
    },
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    build: { sourcemap: false },
  }
})
