import { defineConfig } from 'vite';

export default defineConfig({
    build: {
        target: "node18",
        ssr: 'src/index.ts',
        rollupOptions: {
            // hercules and the vendor SDK stay external: they are installed in
            // the image by `npm ci` (PKG-02).
            external: (id) =>
                [
                    'fs',
                    'path',
                    'typescript',
                    '@code0-tech/hercules',__SDK_EXTERNAL__
                ].includes(id) || id.startsWith('node:')
        }
    }
});
