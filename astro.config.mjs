import { defineConfig } from 'astro/config';

export default defineConfig({
  site: process.env.SITE_URL || 'https://janelle-koenig-site.janellekoenig1.workers.dev',
  base: '/',
  compressHTML: true,
});

