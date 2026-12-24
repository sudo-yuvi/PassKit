import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const publicDir = path.join(repoRoot, 'apps', 'web-vault', 'public');
const packagesDir = path.join(repoRoot, 'packages');
const outDir = path.join(repoRoot, 'apps', 'web-vault', 'dist');

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(from, to);
    } else if (entry.name.endsWith('.ts')) {
      const source = await fs.readFile(from, 'utf8');
      // Rewrite relative .ts imports to .js for static hosting (Vercel)
      const stripped = stripTypeScriptTypes(source, { mode: 'strip', sourceUrl: entry.name })
        .replace(/(\.\.?\/[^'"]+)\.ts(['"])/g, '$1.js$2');
      await fs.writeFile(to.replace(/\.ts$/, '.js'), stripped, 'utf8');
    } else if (entry.name.endsWith('.js')) {
      const source = await fs.readFile(from, 'utf8');
      const rewritten = source.replace(/\/packages\/([^'"]+)\.ts(['"])/g, '/packages/$1.js$2');
      await fs.writeFile(to, rewritten, 'utf8');
    } else {
      await fs.copyFile(from, to);
    }
  }
}

await fs.rm(outDir, { recursive: true, force: true });
await copyDir(publicDir, outDir);
await copyDir(packagesDir, path.join(outDir, 'packages'));

// Inject Vercel/build-time public Supabase config (with project defaults for zero-config deploys)
const supabaseUrl =
  process.env.SUPABASE_URL ??
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  'https://fuagzonnbwryvnzfoler.supabase.co';
const supabaseAnonKey =
  process.env.SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  'sb_publishable_gMWrRe4sLRetyAqpPFyxDA_U5KxJcTD';
const siteUrl = process.env.SITE_URL ?? 'https://pass-kit-alpha.vercel.app';

const configContent = `export const PASSKIT_CONFIG = {
  SUPABASE_URL: ${JSON.stringify(supabaseUrl)},
  SUPABASE_ANON_KEY: ${JSON.stringify(supabaseAnonKey)},
  SITE_URL: ${JSON.stringify(siteUrl)},
};
`;
await fs.writeFile(path.join(outDir, 'config.js'), configContent, 'utf8');
console.log(`Built PassKit static web vault to ${outDir}`);
