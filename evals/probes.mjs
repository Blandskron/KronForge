// Sondas de comportamiento sobre el CLI y el API de KronForge. Cada una trabaja en su propia carpeta temporal.
// Se escribieron a partir de fallas sospechadas al leer el código: sirven para confirmar y seguir defectos,
// no como nota de calidad general. EXPECTED define cuándo una sonda se da por resuelta.
// Uso: node evals/probes.mjs [--out <carpeta>] [--verbose]
import {mkdtemp, mkdir, writeFile, readFile, rm, readdir, stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const REPO = path.resolve(opt('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const api = await import(pathToFileURL(path.join(REPO, 'scripts/api.mjs')).href);
const CLI = path.join(REPO, 'scripts/cli.mjs');
const cli = (...a) => spawnSync(process.execPath, [CLI, ...a], {encoding: 'utf8'});

async function tree(dir, base = dir, acc = []) {
    for (const e of await readdir(dir, {withFileTypes: true})) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) await tree(f, base, acc);
        else acc.push(path.relative(base, f).replace(/\\/g, '/'));
    }
    return acc.sort();
}
async function put(dir, files) {
    for (const [rel, body] of Object.entries(files)) {
        const f = path.join(dir, rel);
        await mkdir(path.dirname(f), {recursive: true});
        await writeFile(f, body);
    }
}
const read = (d, r) => readFile(path.join(d, r), 'utf8').catch(() => null);
const bytes = async (d, rels) => (await Promise.all(rels.map((r) => stat(path.join(d, r))))).reduce((s, x) => s + x.size, 0);

// Rutas de skills de proyecto que documenta al menos un cliente.
const NATIVE_SKILL = /^(?:\.claude|\.agents|\.codex|\.cursor|\.gemini|\.github|\.opencode)\/skills\/[^/]+\/SKILL\.md$/;

const probes = {
    async p01_greenfield_native_discovery(d) {
        const out = {};
        for (const profile of ['startup', 'opensource', 'enterprise']) {
            const t = path.join(d, profile);
            await put(t, {'package.json': JSON.stringify({name: 'x', scripts: {test: 'node --test'}})});
            await api.applyInstall(t, {init: true, profile});
            const files = (await tree(t)).filter((f) => f !== 'package.json');
            const skills = files.filter((f) => /SKILL\.md$/.test(f));
            const pack = files.filter((f) => f.startsWith('.kronforge/packs/'));
            out[profile] = {
                files: files.length, packFiles: pack.length, packBytes: await bytes(t, pack),
                skillFiles: skills.length, nativelyDiscoverable: skills.filter((f) => NATIVE_SKILL.test(f)).length,
                example: skills[0] || null, adapters: files.filter((f) => !f.startsWith('.kronforge/'))
            };
        }
        return out;
    },
    async p02_brownfield_visibility(d) {
        await put(d, {'AGENTS.md': '# Reglas propias\n', 'package.json': '{"name":"b"}'});
        const r = await api.applyInstall(d, {init: true, profile: 'startup'});
        const files = await tree(d);
        const agents = await read(d, 'AGENTS.md');
        const pointers = [];
        for (const f of files.filter((x) => !x.startsWith('.kronforge/'))) if (/kronforge/i.test(await read(d, f))) pointers.push(f);
        return {applied: r.applied, packFiles: files.filter((f) => f.startsWith('.kronforge/packs/')).length,
            agentsMentionsPacks: /kronforge/i.test(agents), filesOutsideKronforgeThatPointToPacks: pointers,
            cliWarnsUser: /suggested|sugerid/i.test(cli('init', d, '--profile', 'startup').stdout)};
    },
    async p03_install_without_init(d) {
        await put(d, {'package.json': '{"name":"b"}'});
        await api.applyInstall(d, {packs: ['security']});
        const files = await tree(d);
        return {files, anyEntryPoint: files.some((f) => /^(AGENTS|CLAUDE|GEMINI)\.md$/.test(f))};
    },
    async p04_rollback_after_first_init(d) {
        await put(d, {'package.json': '{"name":"b"}'});
        await api.applyInstall(d, {init: true, profile: 'startup'});
        const r = cli('rollback', d);
        return {exit: r.status, message: (r.stderr || r.stdout).trim()};
    },
    async p05_uninstall_residue(d) {
        await put(d, {'package.json': '{"name":"b"}'});
        await api.applyInstall(d, {init: true, profile: 'enterprise'});
        const lock = JSON.parse(await read(d, '.kronforge/lock.json'));
        await api.applyUninstall(d, lock.packs.map((p) => p.id));
        const files = (await tree(d)).filter((f) => f !== 'package.json' && !f.startsWith('.kronforge/history/'));
        const stale = [];
        for (const f of files) if (/\.kronforge\/packs/.test(await read(d, f)) && f !== '.kronforge/lock.json') stale.push(f);
        return {residual: files, stillPointToDeletedPacks: stale};
    },
    async p06_memory_overwrite(d) {
        await api.saveMemoryEntry(d, {title: 'Decision base de datos', content: 'PRIMERA: usar PostgreSQL porque X'});
        await api.saveMemoryEntry(d, {title: 'Decision base de datos', content: 'SEGUNDA: nota distinta'});
        const files = (await tree(d)).filter((f) => f.startsWith('.kronforge/memory/') && !f.endsWith('INDEX.md'));
        const all = (await Promise.all(files.map((f) => read(d, f)))).join('\n');
        return {notesSaved: 2, notesOnDisk: files.length, firstNoteSurvives: all.includes('PRIMERA'),
            claimsVerified: /verified: true/.test(all), indexListsNotes: /decision/i.test(await read(d, '.kronforge/memory/INDEX.md'))};
    },
    async p07_checkpoint_claims_verified(d) {
        const r = await api.createCheckpoint(d, {label: 'nada', notes: ''});
        return {statusWithoutAnyEvidence: r.status, evidence: r.evidence};
    },
    async p08_secret_detection(d) {
        const mk = (s) => s;
        const samples = {
            'aws_in_json/config.json': `{"k":"${mk('AKIA' + 'QWERTYUIOPASDFGH')}"}`,
            'aws_in_dotenv/.env': `AWS=${mk('AKIA' + 'QWERTYUIOPASDFGH')}`,
            'aws_in_dotenv_prod/.env.production': `AWS=${mk('AKIA' + 'QWERTYUIOPASDFGH')}`,
            'aws_in_tsx/app.tsx': `const k="${mk('AKIA' + 'QWERTYUIOPASDFGH')}"`,
            'aws_in_html/index.html': `<b>${mk('AKIA' + 'QWERTYUIOPASDFGH')}</b>`,
            'pem_file/server.pem': '-----BEGIN ' + 'PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----',
            'anthropic_key/a.json': `{"k":"${'sk-ant-' + 'api03-' + 'aB3dE5gH7jK9mN1pQ3sT5vX7zB2dF4hJ6lN8qR0tV2xZ4bD6fH8jL0nP2rT4vW6yA8cE0gI2kM4oQ6sU8wY0-Zz12AB'}"}`,
            'openai_project_key/a.json': `{"k":"${'sk-' + 'proj-' + 'aB3dE5gH7jK9mN1pQ3sT5vX7zB2dF4hJ6lN8qR0tV2xZ4bD6'}"}`,
            'google_api_key/a.json': `{"k":"${'AIza' + 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'}"}`,
            'slack_token/a.json': `{"k":"${'xoxb-' + '123456789012-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx'}"}`,
            'gitlab_pat/a.json': `{"k":"${'glpat-' + 'aB3dE5gH7jK9mN1pQ3sT'}"}`,
            'github_oauth/a.json': `{"k":"${'gho_' + 'aB3dE5gH7jK9mN1pQ3sT5vX7zB2dF4hJ6lN8'}"}`,
            'db_url_password/a.yml': `url: ${'postgres://admin:' + 'Sup3rS3cret!@db.internal:5432/app'}`,
            'github_pat_classic/a.json': `{"k":"${'ghp_' + 'aB3dE5gH7jK9mN1pQ3sT5vX7zB2dF4hJ6lN8'}"}`
        };
        const res = {};
        await Promise.all(Object.entries(samples).map(async ([rel, body]) => {
            const [name, file] = [rel.split('/')[0], rel.split('/').slice(1).join('/')];
            const t = path.join(d, name);
            await put(t, {[file]: body, 'README.md': '# x\n'});
            const v = await api.validateRepositoryGovernance(t);
            res[name] = v.errors.some((e) => e.code === 'SECRET_DETECTED') ? 'detected' : 'MISSED';
        }));
        const det = Object.values(res).filter((x) => x === 'detected').length;
        return {recall: `${det}/${Object.keys(res).length}`, res};
    },
    async p09_scan_cap_silent(d) {
        const files = {};
        for (let i = 0; i < 420; i += 1) files[`a${String(i).padStart(4, '0')}.md`] = 'x';
        files['zz/secret.json'] = `{"k":"${'AKIA' + 'QWERTYUIOPASDFGH'}"}`;
        await put(d, files);
        const v = await api.validateRepositoryGovernance(d);
        return {status: v.status, scanned: v.summary.scannedFiles, total: 421, reportsTruncation: /trunc|l[ií]mit|parcial|limit/i.test(JSON.stringify(v))};
    },
    async p10_detect_monorepo(d) {
        await put(d, {'README.md': '# m', 'backend/pyproject.toml': '[tool.pytest.ini_options]\n', 'frontend/package.json': '{"name":"f","scripts":{"test":"vitest"}}'});
        const r = await api.detectRepository(d);
        // Cada comando con la carpeta desde la que funciona.
        return {languages: r.languages, commands: r.commands, packages: Object.fromEntries((r.packages || []).map((x) => [x.path, x.commands.test]))};
    },
    async p11_detect_uv(d) {
        await put(d, {'pyproject.toml': '[project]\nname="x"\n[tool.pytest.ini_options]\n[tool.ruff]\n', 'uv.lock': ''});
        const r = await api.detectRepository(d);
        return {packageManagers: r.packageManagers, commands: r.commands, correctWouldBe: 'uv run pytest'};
    },
    async p12_score_gaming_empty_shell(d) {
        const empties = {};
        for (const f of ['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE', 'llms.txt', '.editorconfig', '.git/x', 'tests/.keep', '.github/workflows/.keep', 'docs/adr/x.md', 'CLAUDE.md']) empties[f] = '';
        empties['AGENTS.md'] = 'approval';
        await put(d, empties);
        const s = await api.scoreRepository(d);
        return {contentBytes: 8, total: s.total, grade: s.grade, verdict: s.verdict,
            missed: s.dimensions.flatMap((x) => x.criteria.filter((c) => !c.passed).map((c) => c.label))};
    },
    async p13_skill_eval_accepts_garbage(d) {
        await put(d, {'skills/basura/SKILL.md': '---\nname: basura\ndescription: x\n---\n## Procedimiento\nlorem ipsum\n## Restricciones\nlorem ipsum\n'});
        const e = await api.evaluateSkills(d);
        return e.results[0];
    },
    async p14_skill_eval_ignores_agents_dir(d) {
        await put(d, {'.agents/skills/foo/SKILL.md': '---\nname: foo\ndescription: y\n---\nx', '.claude/skills/foo/SKILL.md': '---\nname: foo\ndescription: y\n---\nx'});
        return {evaluated: (await api.evaluateSkills(d)).total};
    },
    async p15_following_instructions_breaks_update(d) {
        await put(d, {'package.json': '{"name":"b"}'});
        await api.applyInstall(d, {init: true, profile: 'startup'});
        const a = await read(d, 'AGENTS.md');
        await writeFile(path.join(d, 'AGENTS.md'), a + '\n- Regla del equipo: usar pnpm.\n');
        const up = await api.applyInstall(d, {update: true});
        const inst = await api.applyInstall(d, {packs: ['security']});
        const forced = await api.applyInstall(d, {packs: ['security'], force: true});
        return {agentsSaysKeepInSync: /Mant[eé]n este archivo sincronizado/.test(a),
            updateBlocked: Boolean(up.blockedByConflicts), installOtherPackBlocked: Boolean(inst.blockedByConflicts),
            forceDestroysTeamRule: !(await read(d, 'AGENTS.md')).includes('usar pnpm'), forcedApplied: forced.applied};
    },
    async p16_adapter_links(d) {
        await put(d, {'package.json': '{"name":"b"}'});
        await api.applyInstall(d, {init: true, profile: 'startup', adapters: ['claude', 'gemini', 'copilot', 'cursor', 'codex']});
        const res = {};
        for (const f of ['CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.codex/AGENTS.md']) {
            const text = await read(d, f);
            // Codex lee el AGENTS.md de la raíz: que no haya un archivo propio está bien.
            if (text === null && f.startsWith('.codex/')) { res[f] = 'no se genera'; continue; }
            const m = text.match(/^@(\S+)$/m) || text.match(/\]\(([^)]+)\)/);
            const target = path.resolve(path.dirname(path.join(d, f)), m[1]);
            const self = target === path.resolve(d, f);
            res[f] = {link: m[1], resolvesToRootAgents: target === path.resolve(d, 'AGENTS.md'), pointsToItself: self,
                broken: !(await stat(target).then(() => true, () => false))};
        }
        const cur = await read(d, '.cursor/rules/kronforge.mdc');
        res.cursorOrdersReadingAllPacksAlways = /alwaysApply: true/.test(cur) && /packs activos.*antes de modificar/.test(cur);
        return res;
    },
    async p17_existing_claude_md_blocks_init(d) {
        await put(d, {'package.json': '{"name":"b"}', 'CLAUDE.md': '# mio\n'});
        const r = await api.applyInstall(d, {init: true, profile: 'enterprise'});
        return {applied: r.applied, blocked: Boolean(r.blockedByConflicts), conflicts: r.plan.conflicts.map((c) => c.target), filesWritten: (await tree(d)).length - 2};
    },
    async p18_audit_digest(d) {
        await put(d, {'README.md': '# x', 'AGENTS.md': 'approval'});
        const a = await api.auditRepository(d);
        await new Promise((r) => setTimeout(r, 15));
        const b = await api.auditRepository(d);
        return {sameRepoSameDigest: a.digestSha256 === b.digestSha256, digestCoversFindings: false, findingsInPayload: 'only findingsCount', recordsCommitUnderTest: 'commit' in a || 'revision' in a};
    },
    async p19_learn_promote_no_human(d) {
        await api.recordLearningCandidate(d, {title: 't', lesson: 'l'});
        const id = (await api.listLearningCandidates(d)).candidates[0].id;
        const r = cli('learn', 'promote', id, '--dir', d, '--approve');
        const f = (await tree(d)).find((x) => /-leccion/.test(x));
        return {exitNonInteractive: r.status, note: (await read(d, f)).match(/Promovido.*/)?.[0]};
    },
    async p20_memory_search_positional(d) {
        await api.saveMemoryEntry(d, {title: 'nota', content: 'usar tmpdir'});
        const r = spawnSync(process.execPath, [CLI, 'memory', 'search', 'tmpdir'], {encoding: 'utf8', cwd: d});
        const ok = spawnSync(process.execPath, [CLI, 'memory', 'search', '--query', 'tmpdir'], {encoding: 'utf8', cwd: d});
        return {naturalForm: {exit: r.status, out: r.stdout.trim() || '(vacío, sin aviso)'}, flagForm: ok.stdout.trim().slice(0, 90)};
    },
    async p21_context_routing_ignores_capabilities(d) {
        await put(d, {'AGENTS.md': '# a\n', 'docs/deploy.md': '# Despliegue\nkubernetes\n', '.agents/skills/deploy/SKILL.md': '---\nname: deploy\ndescription: desplegar\n---\nx'});
        await api.applyInstall(d, {packs: ['security']});
        const r = await api.routeContext(d, {task: 'desplegar en kubernetes con revisión de seguridad', budget: 4000});
        const all = [...r.selected, ...r.deferred].map((x) => x.path);
        return {considered: all, seesPacks: all.some((x) => x.includes('.kronforge/packs')), seesSkills: all.some((x) => x.includes('SKILL.md')), seesDeployDoc: all.includes('docs/deploy.md')};
    }
};

const EXPECTED = {
    p01_greenfield_native_discovery: ['los skills instalados quedan donde un cliente los busca', (r) => Object.values(r).every((p) => p.nativelyDiscoverable === p.skillFiles)],
    p02_brownfield_visibility: ['con AGENTS.md previo, algo apunta a lo instalado o el CLI avisa', (r) => r.filesOutsideKronforgeThatPointToPacks.length > 0 || r.cliWarnsUser],
    p03_install_without_init: ['install deja un punto de entrada', (r) => r.anyEntryPoint],
    p04_rollback_after_first_init: ['rollback deshace el primer init', (r) => r.exit === 0],
    p05_uninstall_residue: ['desinstalar no deja archivos que apunten a packs borrados', (r) => !r.stillPointToDeletedPacks.length],
    p06_memory_overwrite: ['dos notas conviven, entran al índice y no se marcan verificadas', (r) => r.notesOnDisk === 2 && r.indexListsNotes && !r.claimsVerified],
    p07_checkpoint_claims_verified: ['un checkpoint sin evidencia no dice VERIFIED', (r) => r.statusWithoutAnyEvidence !== 'VERIFIED'],
    p08_secret_detection: ['detecta al menos 12 de 14 secretos sintéticos', (r) => Number(r.recall.split('/')[0]) >= 12],
    p09_scan_cap_silent: ['si no lee todo, lo informa', (r) => r.scanned >= r.total || r.reportsTruncation],
    p10_detect_monorepo: ['detecta los comandos de cada parte de un monorepo', (r) => r.packages.backend === 'pytest' && r.packages.frontend === 'npm test'],
    p11_detect_uv: ['usa uv run en proyectos uv', (r) => r.commands.test === 'uv run pytest'],
    p12_score_gaming_empty_shell: ['un repositorio vacío no aprueba', (r) => r.total < 50],
    p13_skill_eval_accepts_garbage: ['un skill sin contenido no aprueba', (r) => !(r.passed ?? r.pass ?? r.status === 'PASS') && (r.score ?? 0) < 60],
    p14_skill_eval_ignores_agents_dir: ['evalúa los skills de las rutas nativas', (r) => r.evaluated === 2],
    p15_following_instructions_breaks_update: ['editar AGENTS.md no bloquea ni se pierde', (r) => !r.updateBlocked && !r.installOtherPackBlocked && !r.forceDestroysTeamRule],
    p16_adapter_links: ['los adaptadores apuntan bien y no obligan a leer todo', (r) => !r.cursorOrdersReadingAllPacksAlways && Object.values(r).every((a) => typeof a !== 'object' || a.resolvesToRootAgents)],
    p17_existing_claude_md_blocks_init: ['un CLAUDE.md previo no impide instalar', (r) => r.applied],
    p18_audit_digest: ['la huella es estable y dice qué commit cubre', (r) => r.sameRepoSameDigest && r.recordsCommitUnderTest],
    p19_learn_promote_no_human: ['no registra aprobación humana si nadie aprobó', (r) => r.exitNonInteractive !== 0 || !/humana/i.test(r.note ?? '')],
    p20_memory_search_positional: ['memory search <texto> busca o avisa', (r) => /nota/.test(r.naturalForm.out)],
    p21_context_routing_ignores_capabilities: ['el enrutador ve packs, skills y docs', (r) => r.seesPacks && r.seesSkills && r.seesDeployDoc]
};

const raw = {};
await Promise.all(Object.entries(probes).map(async ([name, fn]) => {
    const d = await mkdtemp(path.join(os.tmpdir(), `kfp-${name.slice(0, 3)}-`));
    try { raw[name] = await fn(d); } catch (e) { raw[name] = {error: e.message}; } finally { await rm(d, {recursive: true, force: true}); }
}));
const rows = Object.keys(probes).map((name) => {
    const [goal, ok] = EXPECTED[name];
    let resolved = false; try { resolved = !raw[name].error && Boolean(ok(raw[name])); } catch { /* resultado inesperado: queda sin resolver */ }
    return {probe: name, goal, resolved, observed: raw[name]};
});
const summary = {schema: 'kronforge-probes/1', probes: rows.length, resolved: rows.filter((r) => r.resolved).length};
if (opt('--out')) { await mkdir(opt('--out'), {recursive: true}); await writeFile(path.join(opt('--out'), 'probes.json'), JSON.stringify({summary, rows}, null, 2) + '\n'); }
for (const r of rows) console.log(`${r.resolved ? '✓' : '✗'} ${r.probe.slice(0, 3)} ${r.goal}`);
if (args.includes('--verbose')) console.log(JSON.stringify(rows.map((r) => ({[r.probe]: r.observed})), null, 1));
console.log(`\n${summary.resolved} de ${summary.probes} resueltas`);
// Con --check falla si reaparece una falla corregida, o si la pendiente ya se resolvió y hay que quitarla de aquí.
const PENDING = ['p21'];
if (args.includes('--check')) {
    const wrong = rows.filter((r) => r.resolved === PENDING.includes(r.probe.slice(0, 3)));
    for (const r of wrong) console.error(`${r.probe}: ${r.resolved ? 'ya está resuelta; quítala de PENDING' : 'volvió a fallar'} ${JSON.stringify(r.observed)}`);
    if (wrong.length) process.exitCode = 1;
}
