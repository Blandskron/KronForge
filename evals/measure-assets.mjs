// Mide cada activo publicado de KronForge sin usar ningún modelo.
// Uso: node evals/measure-assets.mjs [--out <carpeta>]
// No escribe nada salvo que se indique --out.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const ROOT = path.resolve(opt('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
// Calibrado con el uso real de Claude Opus 5.6 sobre contenido de este repositorio (rango observado 2,2-2,5).
const BYTES_PER_TOKEN = 2.35;

const {ENGINEERING_PACKS} = await import(pathToFileURL(path.join(ROOT, 'scripts/lib/packs.mjs')).href);
const catalog = JSON.parse(await readFile(path.join(ROOT, 'library/catalog.json'), 'utf8'));

const items = catalog.assets.map((a) => ({id: a.id, type: a.type, status: a.status, summary: a.summary, file: `library/${a.path}`}));
items.push({id: 'prompts.agents-first-documentation-review', type: 'prompt maestro', status: 'stable', summary: '', file: 'prompts/agents-first-documentation-review.prompt.md'});

const packTargets = new Map();
const installed = new Set();
for (const pack of Object.values(ENGINEERING_PACKS)) for (const e of pack.entries) {
    const key = e.assetId || 'prompts.agents-first-documentation-review';
    packTargets.set(key, [...(packTargets.get(key) || []), {pack: pack.id, target: e.target}]);
    installed.add(e.target);
}

const split = (raw) => {
    const text = raw.replace(/\r\n/g, '\n');
    const m = text.match(/^---\n([\s\S]*?)\n---\n/);
    return {front: m ? m[1] : '', body: m ? text.slice(m[0].length) : text};
};
const words = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
const shingles = (t, n = 5) => { const w = words(t); const s = new Set(); for (let i = 0; i + n <= w.length; i++) s.add(w.slice(i, i + n).join(' ')); return s; };

// Un escalar YAML sin comillas no puede contener ": " ni " #": un parser estándar lo rechaza o lo trunca.
const invalidYaml = (front) => front.split('\n').filter((l) => /^[\w-]+: /.test(l)).filter((l) => {
    const v = l.slice(l.indexOf(': ') + 2).trim();
    return v && !/^["'[{|>]/.test(v) && /: | #/.test(v);
}).map((l) => l.split(':')[0]);

const GATE = /aprobaci[oó]n (humana|expl[ií]cita|previa)|tras (la )?aprobaci[oó]n|plan (revisado y )?aprobado|sin aprobaci[oó]n|esper(a|ar) (la )?(aprobaci|confirmaci)[oó]n|autorizaci[oó]n (separada|expl[ií]cita|humana)|pregunta al usuario|veredicto humano/i;
const SENSITIVE = /publi(c|qu)|release|despl(ie|e)g|producci[oó]n|productiv|borr|elimin|destruct|irrevers|credencial|secreto|externo|datos reales|\btags?\b|historial|merge|lockfile|cerrar|MAJOR/i;
// Solo cuentan órdenes dirigidas al agente; las frases descriptivas y las prohibiciones sobre producción no son una traba.
const ORDER = /^(#+ .*solo tras aprobaci|[-\d.*\s]*(no|pedir|pide|espera|esperar|toda modificaci[oó]n)\b)/i;
// Exigir permiso para cualquier cambio es general aunque la misma frase nombre además algo sensible.
const ANY_CHANGE = /cualquier (cambio|modificaci[oó]n)|toda modificaci[oó]n/i;
const isGeneral = (line) => ANY_CHANGE.test(line) || !SENSITIVE.test(line);
const RUN_BAN = /no ejecut(es|ar) (el |ning[uú]n )?(c[oó]digo|comando)/i;
const RUN_BAN_OK = /producci[oó]n|productiv|destructiv/i;
const OWN_REPO = /npm run (validate|quality|smoke|build|score)|catalog\.json|library\/(domains|README|catalog)|scripts\/(validate|smoke|build)|docs\/(CHANGELOG|PROMPT_VERSIONING|QUALITY_GATES)|llms\.txt/;

const docs = [];
for (const item of items) {
    const raw = await readFile(path.join(ROOT, item.file), 'utf8');
    const {front, body} = split(raw);
    docs.push({...item, raw, front, body, sh: shingles(body)});
}
const freq = new Map();
for (const d of docs) for (const s of d.sh) freq.set(s, (freq.get(s) || 0) + 1);

const rows = docs.map((d) => {
    const lines = d.body.split('\n').map((l) => l.trim()).filter(Boolean);
    const gates = lines.filter((l) => GATE.test(l) && ORDER.test(l));
    const bans = lines.filter((l) => RUN_BAN.test(l) && !RUN_BAN_OK.test(l));
    const code = (d.body.match(/```[\s\S]*?```/g) || []);
    const execBlocks = code.filter((c) => /^```(bash|sh|shell|console|powershell|js|javascript|ts|python|json|ya?ml)/i.test(c)).length;
    const links = [...d.body.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((h) => !/^(https?:|mailto:|#)/.test(h)).map((h) => h.split('#')[0]);
    const packs = packTargets.get(d.id) || [];
    const brokenInstalled = packs.length ? links.filter((h) => !installed.has(path.posix.normalize(path.posix.join(path.posix.dirname(packs[0].target), h)))).length : null;
    const w = words(d.body).length;
    const anchors = (d.body.match(/`[^`\n]+`/g) || []).length + code.reduce((n, c) => n + c.split('\n').length - 2, 0) + (d.body.match(/\b\d+([.,]\d+)?\s?(%|ms|s|días|KB|MB|tokens|horas|minutos)\b/g) || []).length;
    const bytes = Buffer.byteLength(d.raw);
    return {
        id: d.id, type: d.type, status: d.status, bytes, bodyBytes: Buffer.byteLength(d.body), tokens: Math.round(bytes / BYTES_PER_TOKEN), words: w,
        sharedPct: d.sh.size ? Math.round(100 * [...d.sh].filter((s) => freq.get(s) >= 2).length / d.sh.size) : 0,
        generalGates: gates.filter(isGeneral).length, sensitiveGates: gates.filter((l) => !isGeneral(l)).length,
        runBans: bans.length,
        anchorsPer100w: +(100 * anchors / Math.max(1, w)).toFixed(1), executableBlocks: execBlocks,
        relativeLinks: links.length, brokenLinksInstalled: brokenInstalled,
        ownRepoRefs: lines.filter((l) => OWN_REPO.test(l)).length,
        packs: packs.map((p) => p.pack), invalidYamlKeys: invalidYaml(d.front),
        gateLines: gates, banLines: bans, ownRepoLines: lines.filter((l) => OWN_REPO.test(l))
    };
});

const sum = (xs, k) => xs.reduce((n, x) => n + (x[k] || 0), 0);
const byType = {};
for (const t of [...new Set(rows.map((r) => r.type))]) {
    const xs = rows.filter((r) => r.type === t);
    byType[t] = {
        n: xs.length, bytes: sum(xs, 'bytes'), tokens: sum(xs, 'tokens'), tokensMedian: xs.map((x) => x.tokens).sort((a, b) => a - b)[Math.floor(xs.length / 2)],
        sharedPctMean: Math.round(sum(xs, 'sharedPct') / xs.length), withGeneralGate: xs.filter((x) => x.generalGates).length, withRunBan: xs.filter((x) => x.runBans).length,
        withExecutableBlock: xs.filter((x) => x.executableBlocks).length, inPack: xs.filter((x) => x.packs.length).length,
        brokenWhenInstalled: xs.filter((x) => x.brokenLinksInstalled).length, ownRepoRefs: xs.filter((x) => x.ownRepoRefs).length
    };
}
const summary = {
    schema: 'kronforge-asset-metrics/1', frameworkVersion: catalog.frameworkVersion, bytesPerToken: BYTES_PER_TOKEN, assets: rows.length, byType,
    totals: {bytes: sum(rows, 'bytes'), tokens: sum(rows, 'tokens'), inPack: rows.filter((r) => r.packs.length).length, generalGate: rows.filter((r) => r.generalGates).length, runBan: rows.filter((r) => r.runBans).length, executable: rows.filter((r) => r.executableBlocks).length, invalidYaml: rows.filter((r) => r.invalidYamlKeys.length).map((r) => r.id), brokenWhenInstalled: rows.filter((r) => r.brokenLinksInstalled).length, ownRepoRefs: rows.filter((r) => r.ownRepoRefs).length}
};

const out = opt('--out');
if (out) {
    await mkdir(out, {recursive: true});
    await writeFile(path.join(out, 'assets.json'), JSON.stringify({summary, rows}, null, 2) + '\n');
}
console.log(JSON.stringify(summary, null, 1));
