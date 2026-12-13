import { execFileSync } from 'node:child_process';

function publicationRequested() {
  if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') return true;
  if (process.env.GITHUB_EVENT_NAME !== 'push') return false;
  const before = process.env.ITE_BASE_SHA ?? '';
  const head = process.env.ITE_HEAD_SHA ?? '';
  if (![before, head].every(sha => /^[a-f0-9]{40}$/.test(sha) && !/^0+$/.test(sha))) {
    console.error('Automatic publication skipped: no valid comparison history. Use workflow_dispatch for an explicit release retry.');
    return false;
  }
  try {
    const versions = [before, head].map(sha => JSON.parse(execFileSync('git',
      ['show', `${sha}:package.json`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })).version);
    if (!versions.every(version => typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version))) {
      throw new Error('Release versions must be numbered stable versions');
    }
    return versions[0] !== versions[1];
  } catch {
    console.error('Automatic publication skipped: package versions could not be verified. Use workflow_dispatch for an explicit release retry.');
    return false;
  }
}

process.stdout.write(`${publicationRequested()}\n`);
