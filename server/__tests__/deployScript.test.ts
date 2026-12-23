import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../..');

/**
 * Runs the real deploy.sh against a throwaway git repo. `docker` is a stub that keeps image tags as files,
 * and an image counts as healthy unless the commit it was built from contains a file named "broken".
 */
function sandbox() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'laras-deploy-'));
  const origin = path.join(home, 'origin');
  const bin = path.join(home, 'bin');
  const tags = path.join(home, 'tags');
  for (const dir of [origin, bin, tags, path.join(origin, 'deploy/vps'), path.join(origin, 'drizzle')]) fs.mkdirSync(dir, { recursive: true });
  const git = (...args: string[]) => execFileSync('git', ['-C', origin, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { encoding: 'utf8' }).trim();
  for (const f of ['deploy.sh', 'watchdog.sh', 'docker-compose.yml', 'gateway.conf']) {
    fs.copyFileSync(path.join(ROOT, 'deploy/vps', f), path.join(origin, 'deploy/vps', f));
  }
  git('init', '-q', '-b', 'main');
  const commit = (files: Record<string, string | null>) => {
    for (const [name, body] of Object.entries(files)) {
      if (body === null) fs.rmSync(path.join(origin, name));
      else fs.writeFileSync(path.join(origin, name), body);
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
    return git('rev-parse', 'HEAD');
  };
  fs.writeFileSync(
    path.join(bin, 'docker'),
    `#!/usr/bin/env bash
T="${tags}"; echo "$*" >> "${home}/docker.log"
case "$*" in
  *" build app") [ ! -f src/nobuild ] || exit 1
    id="img-$(cat src/version)"; [ ! -f src/broken ] || id="$id-broken"; echo "$id" > "$T/$APP_TAG" ;;
  "inspect -f {{.Image}} "*) cat "$T/running" 2>/dev/null || exit 1 ;;
  "inspect -f {{.State.Health.Status}} "*) echo "\${STUB_HEALTH:-healthy}" ;;
  "tag "*) src="\${2##*:}"; if [ -f "$T/$src" ]; then cp "$T/$src" "$T/\${3##*:}"; else echo "$2" > "$T/\${3##*:}"; fi ;;
  "compose up -d app") cp "$T/latest" "$T/running" ;;
  "compose exec -T app"*) ! grep -q broken "$T/running" ;;
  "exec laras-v2-db-1 pg_dump"*) echo dump ;;
esac
`,
    { mode: 0o755 }
  );
  fs.writeFileSync(path.join(bin, 'curl'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });
  execFileSync('git', ['clone', '-q', origin, path.join(home, 'repo')], { stdio: 'ignore' });
  fs.copyFileSync(path.join(ROOT, 'deploy/vps/deploy.sh'), path.join(home, 'deploy.sh'));
  fs.chmodSync(path.join(home, 'deploy.sh'), 0o755);
  const run = (script: string, env: Record<string, string> = {}) =>
    spawnSync('bash', [script], { cwd: home, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LARAS_HOME: home, HEALTH_TRIES: '2', HEALTH_WAIT: '0', ...env } });
  return { home, commit, run, read: (f: string) => fs.readFileSync(path.join(home, f), 'utf8').trim(), exists: (f: string) => fs.existsSync(path.join(home, f)) };
}

test('deploy.sh puts the running version back when the new one fails', { skip: process.platform !== 'linux' }, () => {
  const s = sandbox();
  try {
    const good = s.commit({ version: '1' });
    let r = s.run('./deploy.sh');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(s.read('.deployed-sha'), good);
    assert.equal(s.read('tags/running'), 'img-1');
    assert.equal(fs.readdirSync(path.join(s.home, 'pre-migration')).length, 1, 'first run copies the database');

    // Unhealthy version, with a changed compose file
    const compose = s.read('docker-compose.yml');
    s.commit({ version: '2', broken: '', 'deploy/vps/docker-compose.yml': `${compose}\n# changed\n` });
    r = s.run('./deploy.sh');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Went back to .* which is healthy/);
    assert.equal(s.read('tags/running'), 'img-1');
    assert.equal(s.read('tags/latest'), 'img-1', 'the watchdog must not bring the broken image back');
    assert.equal(s.read('.deployed-sha'), good);
    assert.equal(s.read('docker-compose.yml'), compose);

    // Failed build: nothing running changes
    s.commit({ version: '3', broken: null, nobuild: '' });
    r = s.run('./deploy.sh');
    assert.notEqual(r.status, 0);
    assert.equal(s.read('tags/running'), 'img-1');
    assert.equal(s.read('tags/latest'), 'img-1');

    // Fixed version with a migration
    const fixed = s.commit({ version: '4', nobuild: null, 'drizzle/1.sql': 'select 1;' });
    r = s.run('./deploy.sh');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(s.read('.deployed-sha'), fixed);
    assert.equal(s.read('tags/running'), 'img-4');
    assert.ok(!s.exists('backups'), 'deploys leave the nightly backup folder alone');
    assert.doesNotMatch(s.read('docker.log'), /restart/);

    // Watchdog
    assert.equal(s.run('./watchdog.sh', { STUB_HEALTH: 'unhealthy' }).status, 0);
    assert.match(s.read('docker.log'), /compose restart app$/);
  } finally {
    fs.rmSync(s.home, { recursive: true, force: true });
  }
});
