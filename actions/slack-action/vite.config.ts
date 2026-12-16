import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
    build: {
        target: "node24",
        ssr: resolve(import.meta.dirname, 'src/index.ts'),
        rollupOptions: {
            external: (id) =>
                [
                    'fs',
                    'path',
                    'typescript',
                    '@code0-tech/hercules',
                    '@slack/web-api',
                    '@slack/socket-mode',
                    '@nats-io/transport-node'
                ].includes(id) || id.startsWith('node:')
        }
    }
});
