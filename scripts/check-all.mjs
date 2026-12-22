/**
 * Runs every check a commit needs and prints the output of any that fail. Quick checks run
 * beside the sync tests; the app's browser tests then get the computer to themselves, because
 * two sets of browsers at once run out of memory and time out.
 * The database and sync tests need local Supabase: `npm run db:start`.
 */
import { spawn } from 'node:child_process';

const groups = [
  [
    'npm run typecheck',
    'npm run lint',
    'npm run format:check',
    'npm test',
    'npm run test:db',
    'npm run test:e2e:sync',
  ],
  ['npm run test:e2e'],
];

const started = Date.now();
const seconds = () => `${String(Math.round((Date.now() - started) / 1000))}s`;

const run = (command) =>
  new Promise((resolve) => {
    let output = '';
    const child = spawn(command, { shell: true });
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('close', (code) => {
      console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${command} (${seconds()})`);
      resolve({ command, code, output });
    });
  });

const results = [];
for (const group of groups) results.push(...(await Promise.all(group.map(run))));

const failed = results.filter(({ code }) => code !== 0);
for (const { command, output } of failed) console.log(`\n--- ${command}\n${output.slice(-6000)}`);
process.exit(failed.length > 0 ? 1 : 0);
