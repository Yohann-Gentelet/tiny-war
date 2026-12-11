import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sourceBranches = ['main', 'yoy', 'jib', 'wiz'];
const previewBranches = sourceBranches.slice(1);
const pagesBranch = 'gh-pages';
const remote = 'https://github.com/Yohann-Gentelet/tiny-war.git';
const site = 'https://yohann-gentelet.github.io/tiny-war/';

function runGit(args, { cwd, input } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    input,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args[0]} failed.`);
  return result.stdout;
}

function publish(branches) {
  const directory = mkdtempSync(join(tmpdir(), 'tiny-war-pages-'));
  try {
    const git = (...args) => runGit(args, { cwd: directory }).trim();
    const ref = branch => `refs/heads/${branch}`;
    const entries = tree => {
      const listing = runGit(['ls-tree', '-z', tree], { cwd: directory });
      return new Map(
        listing.split('\0').filter(Boolean).map(entry => [entry.slice(entry.indexOf('\t') + 1), entry]),
      );
    };

    git('init', '--bare', '--quiet');
    git('fetch', '--no-tags', remote, ...[pagesBranch, ...branches].map(branch => `${ref(branch)}:${ref(branch)}`));
    const parent = git('rev-parse', ref(pagesBranch));
    const oldRoot = entries(parent);
    const root = branches.includes('main') ? entries(`${ref('main')}:dist`) : new Map(oldRoot);
    if (!root.has('index.html')) throw new Error('The Pages root needs an index.html.');

    for (const branch of previewBranches) {
      if (branches.includes('main') && root.has(branch)) {
        throw new Error(`main:dist already uses the reserved ${branch}/ preview path.`);
      }
      if (branches.includes(branch)) {
        const tree = git('rev-parse', `${ref(branch)}:dist`);
        if (!entries(tree).has('index.html')) throw new Error(`${branch}:dist needs an index.html.`);
        root.set(branch, `040000 tree ${tree}\t${branch}`);
      } else if (oldRoot.has(branch)) {
        root.set(branch, oldRoot.get(branch));
      }
    }

    // Serve the committed static files directly, including files Jekyll would filter out.
    const emptyBlob = runGit(['hash-object', '-w', '--stdin'], { cwd: directory, input: '' }).trim();
    root.set('.nojekyll', `100644 blob ${emptyBlob}\t.nojekyll`);
    const tree = runGit(['mktree', '-z'], {
      cwd: directory,
      input: [...root.values()].join('\0') + '\0',
    }).trim();

    if (tree === git('rev-parse', `${parent}^{tree}`)) {
      console.log('The requested Pages builds are already published on gh-pages.');
    } else {
      const sources = branches.map(branch => `${branch} ${git('rev-parse', ref(branch))}`).join('\n');
      const commit = git('commit-tree', tree, '-p', parent,
        '-m', `Publish Tiny War Pages for ${branches.join(', ')}`, '-m', sources);
      git('push', remote, `${commit}:${ref(pagesBranch)}`);
      console.log('Pushed gh-pages. GitHub Pages will deploy the updated files.');
    }

    for (const branch of branches) console.log(`${branch}: ${branch === 'main' ? site : `${site}${branch}/`}`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const [target, ...extra] = process.argv.slice(2);
if (extra.length || (target !== 'all' && !sourceBranches.includes(target))) {
  console.error(`Usage: npm run pages -- <${sourceBranches.join('|')}|all>`);
  process.exitCode = 1;
} else {
  try {
    publish(target === 'all' ? sourceBranches : [target]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
