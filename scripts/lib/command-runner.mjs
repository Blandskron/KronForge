import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {detectRepository} from './detector.mjs';
import {readLock, writeLock} from './installer.mjs';

// `dev` y `start` no terminan solos, así que no se pueden comprobar así.
export const RUNNABLE_COMMANDS = ['test', 'test:ci', 'lint', 'typecheck', 'build', 'validate', 'quality'];

function currentCommit(root) {
    const git = (...args) => spawnSync('git', args, {cwd: root, encoding: 'utf8'});
    const head = git('rev-parse', '--short', 'HEAD');
    if (head.status !== 0) return null;
    return head.stdout.trim() + (git('status', '--porcelain').stdout.trim() ? '+cambios' : '');
}

// Ejecuta los comandos detectados que se pidan, en la raíz y en cada paquete, y anota el resultado en el lock si lo hay.
export async function runDetectedCommands(targetDir, {names = [], dryRun = false, stdio = 'ignore'} = {}) {
    const invalid = names.filter((name) => !RUNNABLE_COMMANDS.includes(name));
    if (!names.length || invalid.length) {
        throw new Error(`Indica qué ejecutar: ${RUNNABLE_COMMANDS.join(', ')}.${invalid.length ? ` No se admite: ${invalid.join(', ')}.` : ''}`);
    }
    const detection = await detectRepository(targetDir);
    const {root} = detection;
    const selected = [{path: '.', commands: detection.commands}, ...detection.packages]
        .flatMap((item) => names.filter((name) => item.commands[name]).map((name) => ({path: item.path, name, command: item.commands[name]})));
    if (dryRun || !selected.length) return {dryRun, recorded: false, runs: selected};

    const commit = currentCommit(root);
    const runs = selected.map((item) => {
        // CI=true evita que herramientas como vitest o Karma se queden esperando cambios.
        const {status} = spawnSync(item.command, {cwd: path.join(root, item.path), shell: true, stdio, env: {...process.env, CI: 'true'}});
        return {...item, ok: status === 0, exitCode: status, at: new Date().toISOString().slice(0, 10), commit, platform: process.platform};
    });

    const lock = await readLock(root);
    if (lock) {
        const key = (run) => `${run.path} ${run.name}`;
        const fresh = new Set(runs.map(key));
        await writeLock(root, {...lock, commandRuns: [...(lock.commandRuns || []).filter((run) => !fresh.has(key(run))), ...runs]});
    }
    return {dryRun, recorded: Boolean(lock), runs};
}
