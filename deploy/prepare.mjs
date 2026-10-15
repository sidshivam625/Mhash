// Generates everything secret for a deployment, once, so nothing has to be typed or pasted by hand:
//   the three database logins the app uses (and the SQL that creates them) and the connection strings for Secret Manager.
// Staff sign-in is not generated here: it is Google sign-in, set up in the Google Cloud console (docs/google-sign-in.md).
// Output goes to deploy/out.local/, which git ignores (*.local). Run it again only if you want NEW secrets: the old ones
// stop working once you recreate the roles and secrets from the new files.
//
//   node deploy/prepare.mjs --project feelfree-511622 --region asia-south1 --instance feelfree-db
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const need = name => option(name) ?? (console.error(`Missing --${name}`), process.exit(2));

const project = need('project'), region = need('region'), instance = need('instance'), database = option('database', 'fftrust');
for (const [label, value] of [['project', project], ['region', region], ['instance', instance], ['database', database]]) {
  if (!/^[a-z0-9][a-z0-9_.:-]*$/i.test(value)) { console.error(`--${label} "${value}" has characters this script will not put in a URL or SQL.`); process.exit(2); }
}

const secret = bytes => randomBytes(bytes).toString('hex');
const logins = { read: ['svc_read', 'ft_analyst'], ingest: ['svc_ingest', 'ft_collector'], review: ['svc_review', 'ft_api'] };
const out = new URL('./out.local/', import.meta.url);
const outputs = ['roles.sql', ...Object.keys(logins).map(kind => `app-${kind}-url`)];
mkdirSync(out, { recursive: true, mode: 0o700 });
const existing = outputs.filter(name => existsSync(new URL(name, out)));
if (existing.length) {
  console.error(`Refusing to overwrite existing deployment secrets in deploy/out.local/: ${existing.join(', ')}. Rotate them deliberately if needed.`);
  process.exit(2);
}
const passwords = Object.fromEntries(Object.keys(logins).map(kind => [kind, secret(24)]));
const write = (name, value) => writeFileSync(new URL(name, out), value, { flag: 'wx', mode: 0o600 });

// The app refuses owner/superuser connections, so it gets three least-privilege logins that inherit the existing group roles.
write('roles.sql', Object.entries(logins).map(([kind, [login, group]]) => `CREATE ROLE ${login} LOGIN PASSWORD '${passwords[kind]}' IN ROLE ${group};`).join('\n') + '\n');

// No trailing newline: Secret Manager stores the file byte for byte and a newline would end up inside the URL.
const socket = `/cloudsql/${project}:${region}:${instance}`;
for (const [kind, [login]] of Object.entries(logins)) write(`app-${kind}-url`, `postgresql://${login}:${passwords[kind]}@/${database}?host=${socket}`);

console.log('Wrote deploy/out.local/: roles.sql, app-read-url, app-ingest-url, app-review-url');
console.log('Keep that folder private. Staff sign-in is Google sign-in: see docs/google-sign-in.md.');
