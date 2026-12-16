import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Build para o GitHub Pages: o site fica servido num subcaminho
// (https://<usuario>.github.io/reforma/), então os assets precisam do
// prefixo correto no `base`. Para Vercel/Netlify (domínio próprio na raiz),
// use o build padrão (`npm run build`), que mantém `base: '/'`.
export default defineConfig({
  base: '/reforma/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist-pages',
  },
})
