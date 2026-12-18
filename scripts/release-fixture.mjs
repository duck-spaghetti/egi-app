/** Restrict this milestone's release machinery to explicitly marked local test repos. */
import {readFileSync, realpathSync, lstatSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

export function fixtureRepository(cwd = process.cwd(), env = process.env) {
  const root = realpathSync(cwd);
  if (!env.EGI_RELEASE_FIXTURE_ROOT || realpathSync(env.EGI_RELEASE_FIXTURE_ROOT) !== root ||
      !lstatSync(join(root, '.git')).isDirectory() || !basename(dirname(root)).startsWith('egi_lane_c_release_')) {
    throw new Error('Release disabled outside an owned local fixture');
  }
  const marker = JSON.parse(readFileSync(join(root, '.egi-release-fixture.json'), 'utf8'));
  if (marker.format !== 'egi-release-fixture/1' || marker.root !== root) throw new Error('Invalid release fixture marker');
  const clean = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_')));
  clean.GIT_OPTIONAL_LOCKS = '0'; clean.GIT_TERMINAL_PROMPT = '0';
  const git = (...args) => execFileSync('git', ['-C', root, ...args], {encoding: 'utf8', env: clean}).trim();
  const remote = realpathSync(fileURLToPath(git('remote', 'get-url', 'origin')));
  const expectedRemote = resolve(dirname(root), 'remote.git');
  if (remote !== expectedRemote || realpathSync(expectedRemote) !== expectedRemote || marker.remote !== remote) {
    throw new Error('Release fixture remote must be its sibling local bare repository');
  }
  const base = git('rev-parse', 'refs/tags/v0.2.0');
  if (base !== marker.baseline_revision) throw new Error('Release baseline must match the initial 0.2.0 anchor');
  git('merge-base', '--is-ancestor', base, 'HEAD');
  if (git('status', '--porcelain', '--untracked-files=normal')) throw new Error('Release requires a clean fixture revision');
  return {root, marker, repositoryUrl: pathToFileURL(remote).href};
}
