// Tulosteet (tulosteet.html) omana rakennuksenaan samaan dist-kansioon (npm run build ajaa tämän toisena), jotta sen
// moduulit eivät muuta julkisen sovelluksen ja mobiilikirjauksen paloja.
import { defineConfig } from 'vite'
import perus from './vite.config.js'

export default defineConfig({
  ...perus,
  build: {
    ...perus.build,
    emptyOutDir: false,
    rollupOptions: { ...perus.build.rollupOptions, input: { tulosteet: 'tulosteet.html' } }
  }
})
