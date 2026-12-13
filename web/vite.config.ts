import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' нужен для GitHub Pages: сайт открывается по адресу вида имя.github.io/soww-crm/
export default defineConfig({ plugins: [react()], base: './' });
