/** Local-only introduction: real repository execution is deliberately not activated. */
import {fileURLToPath} from 'node:url';
import {fixtureRepository} from './scripts/release-fixture.mjs';

// This guard runs during config loading, before semantic-release verifies push auth.
const fixture = fixtureRepository();
const python = process.env.EGI_RELEASE_PYTHON;
if (!python) throw new Error('Select the owned release build Python explicitly');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const script = fileURLToPath(new URL('./scripts/release_package.py', import.meta.url));
const command = `${quote(python)} ${quote(script)}`;
const parserOpts = {
  headerPattern: /^(\w*)(?:\((.*)\))?!?: (.*)$/,
  headerCorrespondence: ['type', 'scope', 'subject'],
  breakingHeaderPattern: /^(\w*)(?:\((.*)\))?!: (.*)$/,
  noteKeywords: ['BREAKING CHANGE', 'BREAKING-CHANGE'],
};
export default {
  repositoryUrl: fixture.repositoryUrl,
  branches: ['main', {name: 'release/rc', channel: 'rc', prerelease: 'rc'}],
  tagFormat: 'v${version}',
  ci: false,
  plugins: [
    ['@semantic-release/commit-analyzer', {parserOpts, releaseRules: [
      {breaking: true, release: 'major'}, {type: 'feat', release: 'minor'},
      {type: 'fix', release: 'patch'}, {type: '!(feat|fix)', release: false}, {revert: true, release: false},
    ]}],
    ['@semantic-release/release-notes-generator', {parserOpts, linkCompare: false, linkReferences: false}],
    ['@semantic-release/exec', {
      verifyConditionsCmd: `${command} verify`,
      verifyReleaseCmd: `${command} verify --version '\${nextRelease.version}' --revision '\${nextRelease.gitHead}'`,
      prepareCmd: `${command} prepare --version '\${nextRelease.version}' --revision '\${nextRelease.gitHead}'`,
    }],
  ],
};
