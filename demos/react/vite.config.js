import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    plugins: [react()],

    // The translations and the templates are shared with the other demos.
    // In your project just put them in public/culture and public/templates.
    publicDir: '../common',

    // Needed only here, because the demo uses the library from the same repository
    resolve: { dedupe: ['react'] }
});
