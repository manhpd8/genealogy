import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const vars = ['GENEALOGY_DEV_D1_ID', 'ACCESS_HOST', 'ACCESS_TEAM', 'ACCESS_AUD'];
const values = Object.fromEntries(vars.map(key => [key, process.env[key]?.trim()]));
const missing = vars.filter(key => !values[key]);
if (missing.length) throw new Error('Missing Workers Builds variables: ' + missing.join(', '));

const { GENEALOGY_DEV_D1_ID, ACCESS_HOST, ACCESS_TEAM, ACCESS_AUD } = values;
if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(GENEALOGY_DEV_D1_ID) ||
    GENEALOGY_DEV_D1_ID === '00000000-0000-4000-8000-000000000001') {
  throw new Error('Use the ID of a separate development D1 database.');
}
const invalid = [];
if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(ACCESS_HOST) ||
    ACCESS_HOST.toLowerCase().endsWith('.workers.dev')) {
  invalid.push('ACCESS_HOST: enter the protected custom hostname only (no https:// or path)');
}
if (!/^[a-z0-9-]+$/.test(ACCESS_TEAM)) {
  invalid.push('ACCESS_TEAM: enter only the team name before .cloudflareaccess.com');
}
if (!/^[a-f0-9]{64}$/i.test(ACCESS_AUD)) {
  invalid.push('ACCESS_AUD: copy the 64-character hexadecimal Application Audience from Cloudflare Access');
}
if (invalid.length) throw new Error('Invalid Workers Builds variables:\n' + invalid.join('\n'));

const root = new URL('../', import.meta.url);
const config = JSON.parse(await readFile(new URL('wrangler.jsonc', root), 'utf8'));
config.main = '../' + config.main;
config.assets.directory = '../public';
config.routes = [{ pattern: ACCESS_HOST, custom_domain: true }];
config.vars = { ACCESS_HOST, ACCESS_TEAM, ACCESS_AUD };
config.d1_databases = [{
  binding: 'DB',
  database_name: 'genealogy-development',
  database_id: GENEALOGY_DEV_D1_ID,
}];

const dir = new URL('.wrangler/', root);
await mkdir(dir, { recursive: true });
await writeFile(new URL('development.json', dir), JSON.stringify(config, null, 2));

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--dry-run')) {
  throw new Error('Only --dry-run is supported as an optional argument.');
}
const result = spawnSync(process.execPath, [
  fileURLToPath(new URL('node_modules/wrangler/bin/wrangler.js', root)),
  'deploy', '--config', '.wrangler/development.json', ...args,
], { cwd: fileURLToPath(root), stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
