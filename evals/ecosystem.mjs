// Aplica KronForge, en solo lectura, a todos los repositorios Git de una carpeta y resume qué tan útil es en cada uno.
// No conoce ningún proyecto por su nombre: sirve igual para el ecosistema Kron que para cualquier otra carpeta.
// Uso: node evals/ecosystem.mjs --repos <carpeta> [--out <carpeta>]
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const ROOT = path.resolve(opt('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
if (!opt('--repos')) { console.error('Falta --repos <carpeta con repositorios Git>'); process.exit(2); }
const BASE = path.resolve(opt('--repos'));
const {detectRepository, validateRepositoryGovernance, scoreRepository} = await import(pathToFileURL(path.join(ROOT, 'scripts/api.mjs')).href);

const read = (f) => readFile(f, 'utf8').then((t) => t.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'), () => null);
const exists = (f) => stat(f).then(() => true, () => false);
const SKILL_DIRS = ['.agents/skills', '.claude/skills', '.github/skills', '.cursor/skills', '.gemini/skills', 'skills'];
const SKIP = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next', '.angular', 'coverage']);

async function count(dir) {
    let n = 0;
    for (const e of await readdir(dir, {withFileTypes: true}).catch(() => [])) {
        if (e.isDirectory()) { if (!SKIP.has(e.name)) n += await count(path.join(dir, e.name)); } else if (e.isFile()) n++;
    }
    return n;
}

// Defectos que un cliente real nota al cargar el skill.
function skillProblems(text, folder) {
    const front = text.match(/^---\n([\s\S]*?)\n---(\n|$)/)?.[1];
    if (!front) return ['sin front matter'];
    const out = [];
    for (const l of front.split('\n')) {
        const v = l.match(/^[\w-]+: (.*)$/)?.[1]?.trim();
        if (v && !/^["'[{|>]/.test(v) && /: | #/.test(v)) out.push(`YAML inválido en ${l.split(':')[0]}`);
    }
    const name = front.match(/^name: *(.*)$/m)?.[1].replace(/["']/g, '').trim();
    if (name !== folder) out.push(`name "${name ?? ''}" distinto de la carpeta`);
    if (!/^description: *\S/m.test(front)) out.push('sin description');
    return out;
}

async function skillsOf(repo) {
    const out = [];
    for (const location of SKILL_DIRS) for (const e of await readdir(path.join(repo, location), {withFileTypes: true}).catch(() => [])) {
        if (!e.isDirectory()) continue;
        const text = await read(path.join(repo, location, e.name, 'SKILL.md'));
        if (text === null) continue;
        const files = await count(path.join(repo, location, e.name));
        out.push({name: e.name, location, bytes: Buffer.byteLength(text), files, digest: createHash('sha256').update(text).digest('hex').slice(0, 12), problems: skillProblems(text, e.name)});
    }
    return out;
}

const names = [];
for (const e of await readdir(BASE, {withFileTypes: true})) if (e.isDirectory() && await exists(path.join(BASE, e.name, '.git'))) names.push(e.name);
const repos = await Promise.all(names.map(async (name) => {
    const dir = path.join(BASE, name);
    const [detected, governance, score, files, skills, agents, claude] = await Promise.all([
        detectRepository(dir), validateRepositoryGovernance(dir), scoreRepository(dir), count(dir), skillsOf(dir), read(path.join(dir, 'AGENTS.md')), read(path.join(dir, 'CLAUDE.md'))]);
    const uv = await exists(path.join(dir, 'uv.lock'));
    // Pruebas de la raíz y de cada parte del monorepo, sin repetir. Se contrastan con lo que documentan el CI y las guías del propio repositorio.
    const parts = [{path: '.', commands: detected.commands || {}}, ...(detected.packages || [])].filter((p) => p.commands.test);
    const tests = [...new Set(parts.map((p) => p.commands.test))];
    const test = tests.join(' | ') || null;
    const workflows = path.join(dir, '.github/workflows');
    const docs = [agents, ...await Promise.all([...['README.md', 'CONTRIBUTING.md'].map((f) => path.join(dir, f)), ...(await readdir(workflows).catch(() => [])).map((f) => path.join(workflows, f))].map(read))].join('\n');
    const undocumented = tests.filter((t) => !docs.includes(t));
    return {
        repo: name, commands: Object.keys(detected.commands || {}).length, test, testLocations: parts.length, undocumentedTests: undocumented,
        commandIssue: !test ? 'no detecta pruebas' : uv && !detected.commands?.test?.startsWith('uv run') ? 'omite `uv run`' : null,
        validate: governance.status, errors: governance.errors.map((x) => x.code), files, scanned: governance.summary.scannedFiles, score: score.total,
        agentsMd: agents !== null, claudeMd: claude === null ? 'no existe' : /^@AGENTS\.md/m.test(claude) ? 'importa AGENTS.md' : 'solo lo menciona',
        kronforgeInstalled: await exists(path.join(dir, '.kronforge/lock.json')), skills
    };
}));

const all = repos.flatMap((r) => r.skills.map((s) => ({repo: r.repo, ...s})));
const groups = Object.values(Object.groupBy(all, (s) => s.name)).filter((g) => new Set(g.map((s) => s.repo)).size > 1);
const summary = {
    schema: 'kronforge-ecosystem/1', repos: repos.length, kronforgeInstalled: repos.filter((r) => r.kronforgeInstalled).length,
    correctTestCommand: repos.filter((r) => !r.commandIssue).length, agentsMd: repos.filter((r) => r.agentsMd).length,
    agentsMdReachesClaudeCode2_1_220: repos.filter((r) => r.agentsMd && r.claudeMd === 'importa AGENTS.md').length,
    skills: all.length, skillsByLocation: Object.fromEntries(Object.entries(Object.groupBy(all, (s) => s.location)).map(([k, v]) => [k, v.length])),
    skillsWithProblems: all.filter((s) => s.problems.length).map((s) => `${s.repo}/${s.name}: ${s.problems.join('; ')}`),
    sharedSkills: groups.map((g) => ({name: g[0].name, repos: g.map((s) => s.repo), versions: new Set(g.map((s) => s.digest)).size}))
};
if (opt('--out')) { await mkdir(opt('--out'), {recursive: true}); await writeFile(path.join(opt('--out'), 'ecosystem.json'), JSON.stringify({summary, repos}, null, 2) + '\n'); }
console.table(repos.map((r) => ({repo: r.repo, 'comando de pruebas': r.test ?? '—', carpetas: r.testLocations, 'sin documentar': r.undocumentedTests.join(' | '), problema: r.commandIssue ?? '', validate: r.validate, 'leídos/total': `${r.scanned}/${r.files}`, score: r.score, 'CLAUDE.md': r.claudeMd, skills: r.skills.length})));
console.log(JSON.stringify(summary, null, 1));
