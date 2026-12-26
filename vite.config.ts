import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Uses './' when building for Capacitor Android/iOS, '/fieldtrack/' for GitHub Pages.
const isCapacitor = process.env.CAPACITOR_BUILD === 'true';

export default defineConfig({
  base: isCapacitor ? './' : '/fieldtrack/',
  plugins: [react(), tailwindcss()],
});
