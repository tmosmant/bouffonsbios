// @ts-check
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';

// @astrojs/cloudflare v13 intègre @cloudflare/vite-plugin :
// `astro dev` tourne dans Miniflare avec les vrais bindings (D1, KV…).
export default defineConfig({
  site: 'https://bouffonsbios.org',
  integrations: [sitemap({ filter: (url) => new URL(url).pathname.replace(/\/$/, '') !== '/404' })],
  // Les affiches sont allégées au build, sans service d’images Cloudflare.
  adapter: cloudflare({ imageService: 'compile' }),
});
