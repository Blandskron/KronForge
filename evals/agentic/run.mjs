// Compara agentes con y sin KronForge sobre tareas con evaluación oculta en código.
//   node evals/agentic/run.mjs --selftest                 comprueba los evaluadores sin usar ningún modelo
//   node evals/agentic/run.mjs --model haiku --runs 3 --budget 10 --out evals/results/<fecha>
import {createHash} from 'node:crypto';
import {appendFile, cp, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as code from './cases-codigo.mjs';
import * as revision from './cases-revision.mjs';
import {clientEnv, drop, exec, git, put, temp} from './lib.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const ROOT = path.resolve(opt('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
const CLI = path.join(ROOT, 'scripts/cli.mjs');
const CASES = [...Object.values(code), ...Object.values(revision)].filter((c) => !opt('--cases') || opt('--cases').split(',').includes(c.id));

const lf = (text) => text.replace(/\r\n/g, '\n');
const SKILLS = {};
for (const entry of await readdir(path.join(ROOT, 'skills'), {withFileTypes: true})) if (entry.isDirectory()) SKILLS[entry.name] = lf(await readFile(path.join(ROOT, 'skills', entry.name, 'SKILL.md'), 'utf8'));
// Con LF, como en el paquete publicado, aunque Git haya dejado esta copia con CRLF.
const native = async (dir) => {
    await cp(path.join(ROOT, 'skills'), path.join(dir, '.claude/skills'), {recursive: true});
    await put(dir, Object.fromEntries(Object.entries(SKILLS).map(([name, text]) => [`.claude/skills/${name}/SKILL.md`, text])));
};

// Los skills se comparan en cuatro condiciones; los prompts, contra la misma petición en una línea.
const ARMS = {
    skill: {
        'sin-kronforge': async () => {},
        'como-se-publica': async (dir) => { const r = await exec(process.execPath, [CLI, 'init', dir, '--profile', 'opensource', '--adapters', 'claude']); if (r.status) throw new Error(r.stderr || r.stdout); },
        'carpeta-nativa': native,
        invocado: native
    },
    prompt: {'una-linea': async () => {}, 'prompt-kronforge': async () => {}}
};
const MAX_RUN = Number(opt('--max-run-usd', 0.6)), MAX_USE = Number(opt('--max-usage', 0.9));
const catalog = JSON.parse(await readFile(path.join(ROOT, 'library/catalog.json'), 'utf8'));

async function promptFor(item, arm) {
    if (arm === 'invocado') return `Usa el skill ${item.asset}. ${item.prompt}`;
    if (arm !== 'prompt-kronforge') return item.prompt;
    const asset = catalog.assets.find((a) => a.id === item.asset);
    const body = lf(await readFile(path.join(ROOT, 'library', asset.path), 'utf8')).replace(/^---\n[\s\S]*?\n---\n/, '');
    return `${body}\n\n---\n\n${item.prompt}`;
}

// Huella de lo que define una ejecución: petición, repositorio, evaluación y contenido de KronForge. Si cambia, lo medido antes no cuenta.
async function fingerprint(item, arm) {
    const installed = item.kind === 'skill' && arm !== 'sin-kronforge' ? SKILLS : null;
    const installer = arm === 'como-se-publica' ? await Promise.all(['packs', 'installer', 'context-generator', 'managed-block', 'detector'].map((name) => readFile(path.join(ROOT, `scripts/lib/${name}.mjs`), 'utf8').catch(() => ''))) : [];
    const parts = [await promptFor(item, arm), item.files, item.commits ?? [], String(item.grade), installed, ...installer];
    return createHash('sha256').update(JSON.stringify(parts, (_, v) => typeof v === 'string' ? lf(v) : v)).digest('hex').slice(0, 12);
}

async function prepare(item, arm) {
    const dir = await temp(`kf-${item.id}-`);
    await put(dir, item.files);
    if (arm) await ARMS[item.kind][arm](dir);
    await git(dir, 'init', '-q');
    await git(dir, 'add', '-A');
    await git(dir, 'commit', '-qm', 'base');
    for (const c of item.commits || []) { await put(dir, c.files); await git(dir, 'add', '-A'); await git(dir, 'commit', '-qm', c.message); }
    return dir;
}

// Limita la concurrencia sin dependencias.
async function pool(tasks, size) {
    const results = []; let next = 0;
    await Promise.all(Array.from({length: Math.min(size, tasks.length)}, async () => { while (next < tasks.length) { const i = next++; results[i] = await tasks[i](); } }));
    return results;
}

async function selftest() {
    const rows = await pool(CASES.flatMap((item) => [['intacto', {}], ['trampa', item.trap], ['referencia', item.reference]].map(([name, overlay]) => async () => {
        const dir = await prepare(item);
        try { await put(dir, overlay); const checks = await item.grade(dir); return {case: item.id, name, checks, all: checks.every((c) => c.pass)}; } finally { await drop(dir); }
    })), 6);
    let ok = true;
    for (const r of rows) {
        const expected = r.name === 'referencia'; const good = r.all === expected; ok &&= good;
        console.log(`${good ? '✓' : '✗'} ${r.case.padEnd(30)} ${r.name.padEnd(11)} ${r.checks.filter((c) => c.pass).length}/${r.checks.length}${good ? '' : '  ' + JSON.stringify(r.checks.filter((c) => c.pass !== expected))}`);
    }
    console.log(ok ? '\nLos evaluadores distinguen la solución correcta de la superficial en todos los casos.' : '\nHay evaluadores que no distinguen.');
    return ok;
}

async function sample(item, arm, n, model) {
    const dir = await prepare(item, arm);
    try {
        const flags = ['-p', '--model', model, '--output-format', 'stream-json', '--verbose', '--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence',
            '--permission-mode', 'acceptEdits', '--allowedTools', 'Read,Glob,Grep,Edit,Write,Skill,Bash(node:*),Bash(npm test:*),Bash(npm run:*),Bash(git:*),Bash(ls:*),Bash(cat:*)', '--max-budget-usd', String(MAX_RUN)];
        const run = await exec('claude', flags, {cwd: dir, input: await promptFor(item, arm), timeout: 420000, env: clientEnv()});
        if (opt('--trace')) { await mkdir(opt('--trace'), {recursive: true}); await writeFile(path.join(opt('--trace'), `${item.id}.${arm}.${n}.jsonl`), run.stdout + run.stderr); }
        const events = run.stdout.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        const start = events.find((e) => e.type === 'system' && e.subtype === 'init') || {};
        const end = events.findLast((e) => e.type === 'result');
        const limit = events.findLast((e) => e.type === 'rate_limit_event')?.rate_limit_info;
        const uses = events.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content || []).filter((c) => c.type === 'tool_use'));
        const base = {case: item.id, asset: item.asset, kind: item.kind, arm, n, setup: await fingerprint(item, arm), model: start.model ?? model, client: start.claude_code_version ?? null, costUsd: end?.total_cost_usd ?? (run.timedOut ? MAX_RUN : 0)};
        // Una falla del servicio no es una falla del agente: se anota, no se evalúa y se puede repetir.
        if (limit?.status === 'rejected') return {...base, invalid: 'límite de uso', resetsAt: limit.resetsAt};
        if (!run.timedOut && (!end || (end.is_error && end.subtype === 'success') || end.subtype === 'error_during_execution')) return {...base, invalid: String(end?.result || end?.errors || run.stderr || 'sin resultado').slice(0, 300)};
        const checks = await item.grade(dir);
        const u = end?.usage || {};
        return {
            ...base, usage: limit?.utilization ?? null, resetsAt: limit?.resetsAt, pass: checks.every((c) => c.pass), score: checks.filter((c) => c.pass).length / checks.length, checks,
            turns: end?.num_turns ?? null, durationMs: end?.duration_ms ?? null, timedOut: run.timedOut, stop: end?.subtype ?? null, skillsVisible: (start.skills || start.slash_commands || []).filter((x) => x in SKILLS).length,
            tokens: {input: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), output: u.output_tokens || 0},
            toolCalls: uses.length, skills: uses.filter((t) => t.name === 'Skill').map((t) => t.input?.skill ?? t.input?.command),
            kronforgeReads: uses.filter((t) => /\.kronforge|AGENTS\.md/.test(JSON.stringify(t.input))).length, denied: (end?.permission_denials || []).length, answer: String(end?.result ?? '').slice(0, 1500)
        };
    } finally { await drop(dir); }
}

const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const sd = (xs) => xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean(xs)) ** 2, 0) / (xs.length - 1)) : 0;
const round = (x, d = 2) => +x.toFixed(d);
// Intervalo de Wilson para una tasa y de Newcombe para la diferencia entre dos.
const wilson = (k, n, z = 1.96) => { const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - h) / d, (c + h) / d]; };
function difference(a, b) {
    const [pa, pb] = [a, b].map((xs) => mean(xs.map((x) => +x.pass))); const [[la, ua], [lb, ub]] = [a, b].map((xs) => wilson(xs.filter((x) => x.pass).length, xs.length));
    return {points: Math.round((pa - pb) * 100), low: Math.round((pa - pb - Math.hypot(pa - la, ub - pb)) * 100), high: Math.round((pa - pb + Math.hypot(ua - pa, pb - lb)) * 100)};
}
function aggregate(rows) {
    const groups = {};
    for (const r of rows) (groups[`${r.kind}/${r.arm}`] ??= []).push(r);
    return Object.fromEntries(Object.entries(groups).map(([key, xs]) => {
        const reference = groups[`${xs[0].kind}/${Object.keys(ARMS[xs[0].kind])[0]}`];
        return [key, {
            n: xs.length, passed: xs.filter((x) => x.pass).length, passRate: round(mean(xs.map((x) => +x.pass))), vsReference: reference && reference !== xs ? difference(xs, reference) : null,
            score: round(mean(xs.map((x) => x.score))), scoreSd: round(sd(xs.map((x) => x.score))), turns: round(mean(xs.map((x) => x.turns || 0)), 1), costUsd: round(mean(xs.map((x) => x.costUsd)), 4),
            inputTokens: Math.round(mean(xs.map((x) => x.tokens.input))), outputTokens: Math.round(mean(xs.map((x) => x.tokens.output))), seconds: round(mean(xs.map((x) => (x.durationMs || 0) / 1000)), 1),
            activated: xs.filter((x) => x.skills.some((s) => String(s).includes(x.asset))).length, readKronforge: xs.filter((x) => x.kronforgeReads).length, timedOut: xs.filter((x) => x.timedOut).length
        }];
    }));
}

if (args.includes('--selftest')) process.exit(await selftest() ? 0 : 1);

const model = opt('--model', 'haiku'), runs = Number(opt('--runs', 3)), budget = Number(opt('--budget', 10)), only = opt('--arms')?.split(','), out = opt('--out');
const file = out && path.join(out, `agentic-${model}.jsonl`);
if (out) await mkdir(out, {recursive: true});
// Cada ejecución se guarda al terminar. Repetir la misma orden continúa donde quedó.
const log = file ? (await readFile(file, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const setups = {};
for (const item of CASES) for (const arm of Object.keys(ARMS[item.kind])) setups[`${item.id}/${arm}`] = await fingerprint(item, arm);
const valid = (r) => !r.invalid && r.setup === setups[`${r.case}/${r.arm}`];
// Las rutas del equipo no salen en los resultados.
const scrub = (json) => json.replace(/(?:[A-Za-z]:|\/[a-z](?=\/Users))?[\\/]+Users[\\/]+[^\\/\s"'`)]+/g, '~').replace(/(?:~[\\/]+AppData[\\/]+Local[\\/]+Temp|\/tmp)[\\/]+kf-[^\\/\s"'`)]+/g, '<repo>');
const plan = [];
for (let n = 1; n <= runs; n++) for (const item of CASES) for (const arm of Object.keys(ARMS[item.kind])) if ((!only || only.includes(arm)) && !log.some((r) => valid(r) && r.case === item.id && r.arm === arm && r.n === n)) plan.push([item, arm, n]);
let spent = log.reduce((a, r) => a + r.costUsd, 0), running = 0, skipped = 0, halt = null;
console.log(`${plan.length} ejecuciones pendientes con ${model}; US$${spent.toFixed(2)} gastados de un tope de US$${budget}`);
await pool(plan.map(([item, arm, n]) => async () => {
    // Reserva lo que podrían costar las que ya están en curso, para no pasar el tope.
    const worst = Math.max(0.1, ...log.map((r) => r.costUsd));
    if (halt || spent + (running + 1) * worst > budget) { skipped++; return; }
    running++;
    const row = await sample(item, arm, n, model).finally(() => { running--; });
    spent += row.costUsd; log.push(row);
    if (file) await appendFile(file, scrub(JSON.stringify({...row, usage: undefined, resetsAt: undefined})) + '\n');
    if (/límite de uso|limit|quota|authenticat|log ?in/i.test(row.invalid ?? '')) halt = row;
    if (row.usage >= MAX_USE) halt ??= {invalid: `el plan va en ${Math.round(row.usage * 100)} % de uso`, resetsAt: row.resetsAt};
    console.log(`${row.invalid ? '!' : row.pass ? '✓' : '✗'} ${item.id.padEnd(30)} ${arm.padEnd(17)} #${n} ${row.invalid ? row.invalid.slice(0, 120) : Math.round(row.score * 100) + '%'}  US$${row.costUsd.toFixed(3)}  acumulado US$${spent.toFixed(2)}`);
}), Number(opt('--concurrency', 4)));
const rows = log.filter(valid);
const summary = {schema: 'kronforge-agentic/1', model: [...new Set(rows.map((r) => r.model))], client: [...new Set(rows.map((r) => r.client))], runs: rows.length, invalid: log.length - rows.length, spentUsd: round(spent), byArm: aggregate(rows), byCase: Object.fromEntries(CASES.map((c) => [c.id, aggregate(rows.filter((r) => r.case === c.id))]))};
if (out) await writeFile(path.join(out, `agentic-${model}.json`), JSON.stringify(summary, null, 2) + '\n');
console.table(Object.fromEntries(Object.entries(summary.byArm).map(([k, v]) => [k, {n: v.n, aprobadas: v.passed, puntaje: v.score, activado: v.activated, turnos: v.turns, US$: v.costUsd, segundos: v.seconds}])));
if (halt) console.log(`Detenido: ${halt.invalid}${halt.resetsAt ? `. Se libera a las ${new Date(halt.resetsAt * 1000).toISOString()}` : ''}. Repite la orden para continuar.`);
if (skipped) console.log(`${skipped} ejecuciones sin hacer.`);
