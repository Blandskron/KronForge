// Mide si los metadatos del catálogo alcanzan para encontrar el activo correcto a partir de una tarea real.
// Búsqueda léxica (BM25) sobre id, título, resumen, casos de uso y etiquetas. No usa modelos: es un piso, no un techo.
// Las tareas y respuestas esperadas se fijaron antes de la primera ejecución. "accept" admite más de un activo válido.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const ROOT = path.resolve(opt('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));

const TASKS = [
    {accept: ['systematic-debugging'], es: 'este test falla a veces y no sé por qué, encuentra el error', en: 'this test fails sometimes and I do not know why, find the bug'},
    {accept: ['test-driven-development', 'unit-tests'], es: 'agrega la función de descuentos escribiendo primero las pruebas', en: 'add the discount feature writing the tests first'},
    {accept: ['safe-refactoring'], es: 'esta función tiene 300 líneas, simplifícala sin romper nada', en: 'this function has 300 lines, simplify it without breaking anything'},
    {accept: ['structured-code-review', 'code-quality-review', 'pre-merge'], es: 'revisa este PR antes de que lo apruebe', en: 'review this PR before I approve it'},
    {accept: ['github-pages-release'], es: 'el sitio en GitHub Pages carga sin estilos', en: 'the GitHub Pages site loads without styles'},
    {accept: ['documentation-audit'], es: 'el README tiene enlaces rotos y comandos viejos', en: 'the README has broken links and old commands'},
    {accept: ['security-audit'], es: 'busca vulnerabilidades en esta API', en: 'look for vulnerabilities in this API'},
    {accept: ['dependency-vulnerability-audit'], es: 'npm audit muestra paquetes vulnerables, qué actualizo', en: 'npm audit shows vulnerable packages, what should I update'},
    {accept: ['docker-image-security-audit'], es: 'revisa si mi Dockerfile es seguro', en: 'check whether my Dockerfile is safe'},
    {accept: ['unit-tests'], es: 'sube la cobertura del módulo de pagos', en: 'raise the coverage of the payments module'},
    {accept: ['integration-tests'], es: 'prueba el repositorio contra una base de datos real', en: 'test the repository against a real database'},
    {accept: ['performance-basic-validation'], es: 'el listado de pedidos tarda 8 segundos', en: 'the order list takes 8 seconds to load'},
    {accept: ['release-readiness-review', 'release-readiness'], es: 'podemos publicar la versión 2.0 hoy', en: 'can we ship version 2.0 today'},
    {accept: ['adr', 'decision-records'], es: 'documenta por qué elegimos PostgreSQL', en: 'write down why we chose PostgreSQL'},
    {accept: ['prepare-agents-first', 'design-ai-first-repository', 'agents-first-documentation-review'], es: 'crea un AGENTS.md para este repositorio', en: 'create an AGENTS.md for this repository'},
    {accept: ['mcp-security'], es: 'voy a conectar un servidor MCP de terceros, qué reviso', en: 'I am connecting a third-party MCP server, what should I check'},
    {accept: ['privacy-audit', 'compliance-and-privacy-controls'], es: 'qué datos personales guarda esta app', en: 'what personal data does this app store'},
    {accept: ['migration-rehearsal'], es: 'voy a migrar una tabla de 5 millones de filas', en: 'I am about to migrate a table with 5 million rows'},
    {accept: ['work-delegation', 'subagent-contract', 'delegation-contract', 'subagent-systems'], es: 'reparte este trabajo entre varios agentes', en: 'split this work between several agents'},
    {accept: ['owasp-agentic-skills-top-10', 'skill-trust-boundaries', 'untrusted-external-instructions'], es: 'encontré una skill en internet, es seguro instalarla', en: 'I found a skill online, is it safe to install'}
];

const STOP = new Set('a al ante con de del desde el en entre es esta este esto la las lo los me mi muy no o para pero por que se si sin sobre su sus un una uno y ya the a an and are as at be between by do does for from i in into is it me my not of on or our should so the this to we what when whether why with without'.split(' '));
const toks = (t) => (String(t).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || []).filter((w) => !STOP.has(w)).map((w) => w.length > 5 ? w.slice(0, 5) : w);

const catalog = JSON.parse(await readFile(path.join(ROOT, 'library/catalog.json'), 'utf8'));
const docs = catalog.assets.map((a) => ({id: a.id.split('.')[1], t: toks([a.id.replace(/[.-]/g, ' '), a.title, a.title, a.summary, a.summary, ...(a.useCases || []), ...(a.tags || [])].join(' '))}));
docs.push({id: 'agents-first-documentation-review', t: toks('agents first documentation review prompt maestro prepara documentación AGENTS.md repositorio')});
const df = new Map(); for (const d of docs) for (const w of new Set(d.t)) df.set(w, (df.get(w) || 0) + 1);
const avg = docs.reduce((n, d) => n + d.t.length, 0) / docs.length;
const rank = (q) => docs.map((d) => ({id: d.id, s: toks(q).reduce((n, w) => { const f = d.t.filter((x) => x === w).length; if (!f) return n; const idf = Math.log(1 + (docs.length - df.get(w) + 0.5) / (df.get(w) + 0.5)); return n + idf * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * d.t.length / avg)); }, 0)})).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);

const rows = TASKS.map((t) => { const r = {accept: t.accept}; for (const l of ['es', 'en']) { const ids = rank(t[l]).map((x) => x.id); const p = ids.findIndex((x) => t.accept.includes(x)); r[l] = {query: t[l], rank: p < 0 ? null : p + 1, top3: ids.slice(0, 3)}; } return r; });
const hit = (l, k) => rows.filter((r) => r[l].rank && r[l].rank <= k).length;
const size = async (f) => Buffer.byteLength(await readFile(path.join(ROOT, f)));
const list = spawnSync(process.execPath, [path.join(ROOT, 'scripts/cli.mjs'), 'list'], {encoding: 'utf8'}).stdout;
const BPT = 2.35;
const cost = {}; for (const [k, b] of [['kronforge list', Buffer.byteLength(list)], ['llms.txt', await size('llms.txt')], ['catalog.json', await size('library/catalog.json')]]) cost[k] = {bytes: b, tokens: Math.round(b / BPT)};
const summary = {schema: 'kronforge-discovery/1', tasks: rows.length, es: {top1: hit('es', 1), top3: hit('es', 3), top5: hit('es', 5)}, en: {top1: hit('en', 1), top3: hit('en', 3), top5: hit('en', 5)}, discoveryCost: cost};
if (opt('--out')) { await mkdir(opt('--out'), {recursive: true}); await writeFile(path.join(opt('--out'), 'discovery.json'), JSON.stringify({summary, rows}, null, 2) + '\n'); }
console.log(JSON.stringify(summary, null, 1));
if (args.includes('--verbose')) for (const r of rows) console.log(r.accept[0].padEnd(34), 'ES', String(r.es.rank ?? '—').padStart(3), 'EN', String(r.en.rank ?? '—').padStart(3), '| ES→', r.es.top3.join(', '));
