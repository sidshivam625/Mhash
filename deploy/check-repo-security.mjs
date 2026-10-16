// Small, dependency-free guard for accidental credential commits. It checks tracked and new, non-ignored files;
// provider secret scanning and rotation still belong in the hosting accounts.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const unsafeName = /(?:^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|id_(?:rsa|ed25519)|credentials\.json|service[-_]?account(?:[-_].*)?\.json|[^/]+\.(?:pem|p12|pfx|key)|out\.local)(?:$|\/)/i;
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /AIza[0-9A-Za-z_-]{35}/,
  /github_pat_[0-9A-Za-z_]{70,}/,
  /gh[pousr]_[0-9A-Za-z]{36,}/,
  /"type"\s*:\s*"service_account"/
];
const problems = [];
for (const filename of files) {
  const normalized = filename.replaceAll('\\', '/');
  if (unsafeName.test(normalized)) problems.push(`${filename}: sensitive filename is tracked`);
  const content = readFileSync(filename);
  if (content.includes(0)) continue;
  const value = content.toString('utf8');
  if (secretPatterns.some(pattern => pattern.test(value))) problems.push(`${filename}: credential-shaped content is tracked`);
}
if (problems.length) {
  console.error(`Repository security check failed:\n${problems.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(`Repository security check passed (${files.length} tracked or new files).`);
}
