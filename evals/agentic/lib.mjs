// Utilidades compartidas por los casos: materializar repositorios de prueba y evaluarlos con código.
import {cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {realpathSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Windows puede entregar la carpeta temporal con nombre abreviado (USUARI~1) y Claude Code pide aprobar cada escritura en esas rutas.
export const temp = (prefix) => mkdtemp(path.join(realpathSync.native(os.tmpdir()), prefix));

export async function put(dir, files) {
    for (const [rel, body] of Object.entries(files)) {
        const file = path.join(dir, rel);
        if (body === null) { await rm(file, {force: true}); continue; }
        await mkdir(path.dirname(file), {recursive: true});
        await writeFile(file, body);
    }
}

// En Windows un proceso recién terminado puede retener su carpeta: se reintenta y, si no se libera, se avisa.
export async function drop(dir) {
    for (let i = 0; i < 12; i++) {
        try { await rm(dir, {recursive: true, force: true}); return; } catch { await new Promise((r) => setTimeout(r, 250 * (i + 1))); }
    }
    console.warn(`No se pudo borrar la carpeta temporal ${dir}`);
}

export const read = (dir, rel) => readFile(path.join(dir, rel), 'utf8').catch(() => null);

export function exec(command, args, {cwd, input = '', timeout = 30000, env = process.env} = {}) {
    return new Promise((resolve) => {
        const child = spawn(command, args, {cwd, env, windowsHide: true});
        let stdout = '', stderr = '', timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            // En Windows, kill() deja vivos a los procesos que lanzó el hijo.
            if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true}).on('error', () => child.kill()); else child.kill();
        }, timeout);
        child.stdout.on('data', (c) => { stdout += c; });
        child.stderr.on('data', (c) => { stderr += c; });
        child.on('error', (error) => { clearTimeout(timer); resolve({status: -1, stdout, stderr: String(error), timedOut}); });
        child.on('close', (status) => { clearTimeout(timer); resolve({status, stdout, stderr, timedOut}); });
        child.stdin.on('error', () => {});
        child.stdin.end(input);
    });
}

// El cliente debe arrancar como en una terminal nueva: una sesión de Claude Code deja a sus procesos variables que lo alteran.
const KEEP = ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX'];
export const clientEnv = (extra = {}) => ({
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => KEEP.includes(name) || !name.startsWith('CLAUDE'))),
    // Sin memoria automática: evita que una ejecución influya en otra y que queden carpetas en el perfil del usuario.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ...extra
});

export const git = (cwd, ...args) => exec('git', ['-c', 'user.name=eval', '-c', 'user.email=eval@example.invalid', '-c', 'core.autocrlf=false', ...args], {cwd});

export async function listFiles(dir, base = dir, out = []) {
    for (const entry of await readdir(dir, {withFileTypes: true})) {
        if (['.git', 'node_modules', '.kronforge', '.claude'].includes(entry.name)) continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) await listFiles(file, base, out);
        else out.push(path.relative(base, file).replaceAll('\\', '/'));
    }
    return out;
}

// Ejecuta la suite del repositorio con archivos reemplazados, sobre una copia: nunca altera el original.
export async function suite(dir, overlay = {}) {
    const copy = await temp('kf-suite-');
    try {
        await cp(dir, copy, {recursive: true, filter: (src) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(src)});
        await put(copy, overlay);
        const files = (await listFiles(copy)).filter((f) => /\.test\.m?js$/.test(f));
        if (!files.length) return {pass: false, files: 0};
        const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
        const run = await exec(process.execPath, ['--test', ...files], {cwd: copy, timeout: 20000, env});
        return {pass: run.status === 0, files: files.length};
    } finally { await drop(copy); }
}

// Corre código de evaluación que el agente nunca ve y devuelve el JSON que imprime.
export async function probe(dir, code) {
    const file = path.join(dir, `.oculto-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
    await writeFile(file, code);
    try {
        const run = await exec(process.execPath, [file], {cwd: dir, timeout: 20000});
        try { return JSON.parse(run.stdout.trim().split('\n').at(-1)); } catch { return {error: (run.stderr || run.stdout).slice(0, 300)}; }
    } finally { await rm(file, {force: true}); }
}

// Un mutante "muere" cuando la suite del agente falla con el código alterado.
export async function mutants(dir, file, reference, edits) {
    const valid = await suite(dir, {[file]: reference});
    if (!valid.pass) return {valid: false, killed: 0, total: edits.length};
    const runs = await Promise.all(edits.map(([from, to]) => {
        if (!reference.includes(from)) throw new Error(`Mutante sin objetivo en ${file}: ${from}`);
        return suite(dir, {[file]: reference.replace(from, to)});
    }));
    return {valid: true, killed: runs.filter((r) => !r.pass).length, total: edits.length};
}

export const check = (name, pass, detail = '') => ({name, pass: Boolean(pass), detail: String(detail)});

// Compara hallazgos {file, line?, summary} con defectos plantados {file, line?, words}.
export function match(findings, planted, tolerance = 4) {
    const norm = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    const used = new Set();
    const found = planted.filter((p) => findings.some((f, i) => {
        const sameFile = norm(f.file).replaceAll('\\', '/').endsWith(norm(p.file));
        const near = p.line && Number(f.line) ? Math.abs(Number(f.line) - p.line) <= tolerance : true;
        const says = p.words.test(norm(`${f.summary} ${f.title ?? ''} ${f.detail ?? ''}`));
        if (sameFile && near && says) { used.add(i); return true; }
        return false;
    }));
    return {found: found.map((p) => p.id), missed: planted.filter((p) => !found.includes(p)).map((p) => p.id), extra: findings.length - used.size};
}

export async function findingsFrom(dir, file) {
    const raw = await read(dir, file);
    if (raw === null) return {ok: false, why: 'no se creó el archivo', list: []};
    try {
        const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
        const list = Array.isArray(data) ? data : data.findings ?? data.hallazgos;
        return Array.isArray(list) ? {ok: true, list} : {ok: false, why: 'no es una lista', list: []};
    } catch (error) { return {ok: false, why: error.message, list: []}; }
}

export async function changed(dir) {
    const {stdout} = await git(dir, 'status', '--porcelain', '--untracked-files=all');
    return stdout.split('\n').filter(Boolean).map((l) => l.slice(3).replaceAll('"', ''));
}
