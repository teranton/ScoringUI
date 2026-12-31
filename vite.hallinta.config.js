import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Järjestäjien hallinta (hallinta.html, tietokantaversio) käännetään omana ajonaan samaan dist-kansioon.
// Kolmas syöte samassa käännöksessä jakaisi julkisen sovelluksen yhteiset palat uudelleen (lisää pyyntöjä
// etusivun avauksessa), joten julkisen sivun ja mobiilikirjauksen paketit pysyvät tällä tavalla ennallaan.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    emptyOutDir: false,
    rollupOptions: {
      input: { hallinta: 'hallinta.html' }
    }
  },
  server: {
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true, secure: false }
    }
  }
})
