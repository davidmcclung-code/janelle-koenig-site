import { defineConfig } from 'astro/config';

const isGitHubPages = process.env.GITHUB_ACTIONS === 'true';

export default defineConfig({
  site: isGitHubPages ? 'https://davidmcclung-code.github.io' : 'https://janellekoenig.com.au',
  base: isGitHubPages ? '/janelle-koenig-site' : '/',
  compressHTML: true,
});

