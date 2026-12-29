import {spawnSync} from 'node:child_process';

// Commit sobre el que se trabaja. `+cambios` avisa de que hay algo sin confirmar; `null`, de que no hay Git o ningún commit.
export function currentCommit(root) {
    const git = (...args) => spawnSync('git', args, {cwd: root, encoding: 'utf8'});
    const head = git('rev-parse', '--short', 'HEAD');
    if (head.status !== 0) return null;
    return head.stdout.trim() + (git('status', '--porcelain').stdout.trim() ? '+cambios' : '');
}
