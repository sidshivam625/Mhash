// Generates everything secret for a deployment, once, so nothing has to be typed or pasted by hand:
//   the three database logins the app uses (and the SQL that creates them), the connection strings for Secret Manager,
//   and the sign-in keys for the analyst and responder accounts.
// Output goes to deploy/out.local/, which git ignores (*.local). Run it again only if you want NEW secrets: the old ones
// stop working once you recreate the roles and secrets from the new files.
//
//   node deploy/prepare.mjs --project feelfree-511622 --region asia-south1 --instance feelfree-db --incidents sim-flood-rich-s42,sim-tsunami-rich-s42
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const need = name => option(name) ?? (console.error(`Missing --${name}`), process.exit(2));

const project = need('project'), region = need('region'), instance = need('instance'), database = option('database', 'fftrust');
const incidents = need('incidents').split(',').map(s => s.trim()).filter(Boolean);
for (const [label, value] of [['project', project], ['region', region], ['instance', instance], ['database', database], ...incidents.map(i => ['incident', i])]) {
  if (!/^[a-z0-9][a-z0-9_.:-]*$/i.test(value)) { console.error(`--${label} "${value}" has characters this script will not put in a URL or SQL.`); process.exit(2); }
}

const secret = bytes => randomBytes(bytes).toString('hex');
const logins = { read: ['svc_read', 'ft_analyst'], ingest: ['svc_ingest', 'ft_collector'], review: ['svc_review', 'ft_api'] };
const out = new URL('./out.local/', import.meta.url);
const outputs = ['roles.sql', ...Object.keys(logins).map(kind => `app-${kind}-url`), 'app-accounts', 'access-keys.txt'];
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

const accounts = [
  { role: 'analyst', name: 'Analyst', actor_key: 'workspace-analyst', incidents, token: secret(24) },
  { role: 'responder', name: 'Field responder', actor_key: 'workspace-responder', incidents, token: secret(24) }
];
write('app-accounts', JSON.stringify(accounts));
write('access-keys.txt', accounts.map(a => `${a.role}: ${a.token}`).join('\n') + '\n');

console.log('Wrote deploy/out.local/: roles.sql, app-read-url, app-ingest-url, app-review-url, app-accounts, access-keys.txt');
console.log('Sign-in keys are in deploy/out.local/access-keys.txt. Keep that file private and do not paste keys into logs.');
