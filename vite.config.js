import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import iconos from './src/tema/plugin.js'

export default defineConfig({
  plugins: [iconos(), react()],
  base: './',
})
