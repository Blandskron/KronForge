import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
    applyInstall,
    auditRepository,
    evaluateSkills,
    renderAssuranceMarkdown,
    scoreRepository
} from '../scripts/api.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts', 'cli.mjs');

async function withTempRepo(callback) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kronforge-c5-'));
    try {
        await callback(dir);
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
}

const TEXT = 'Explica qué hace el proyecto, cómo se trabaja en él y qué cambios necesitan aprobación antes de integrarlos.\n';

async function writeProject(dir) {
    const files = {
        'README.md': `# Demo\n${TEXT}`,
        'AGENTS.md': `# Reglas\n${TEXT}`,
        'CONTRIBUTING.md': TEXT,
        'SECURITY.md': TEXT,
        LICENSE: TEXT,
        'CHANGELOG.md': `# Changelog\n${TEXT}`,
        'docs/guia.md': TEXT,
        '.github/workflows/ci.yml': 'on: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n',
        'package.json': JSON.stringify({name: 'demo-app', scripts: {test: 'node --test'}})
    };
    for (const [file, content] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(dir, file)), {recursive: true});
        await writeFile(path.join(dir, file), content);
    }
}

test('scoreRepository y auditRepository puntúan un repositorio externo con evidencia trazable AFP-004', async () => {
    await withTempRepo(async (dir) => {
        await writeProject(dir);

        const score = await scoreRepository(dir);
        assert.ok(score.total >= 75);
        assert.ok(['A', 'B'].includes(score.grade));
        assert.equal(score.verdict, 'PASS');

        // Instalar KronForge no cambia el puntaje.
        for (const profile of ['startup', 'opensource', 'enterprise']) {
            await applyInstall(dir, {init: true, profile});
            assert.deepEqual((await scoreRepository(dir)).dimensions, score.dimensions, profile);
        }

        const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {cwd: dir, encoding: 'utf8'});
        git('init', '-q');
        git('add', '-A');
        git('commit', '-q', '-m', 'x');
        const audit = await auditRepository(dir);
        assert.equal(audit.commit, git('rev-parse', '--short', 'HEAD').stdout.trim());
        assert.equal((await auditRepository(dir)).digestSha256, audit.digestSha256);
        await writeFile(path.join(dir, 'SECURITY.md'), '');
        const changed = await auditRepository(dir);
        assert.match(changed.commit, /\+cambios$/);
        assert.notEqual(changed.digestSha256, audit.digestSha256);
        assert.equal(audit.protocol, 'AFP-004');
        assert.match(audit.digestSha256, /^[a-f0-9]{64}$/);
        const md = renderAssuranceMarkdown(audit);
        assert.ok(md.includes('KronForge Assurance Report'));
        assert.ok(md.includes(audit.digestSha256));
    });
});

test('un repositorio con archivos vacíos no aprueba aunque tenga todos los nombres', async () => {
    await withTempRepo(async (dir) => {
        await writeProject(dir);
        for (const file of ['README.md', 'LICENSE', 'SECURITY.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'AGENTS.md', 'docs/guia.md', '.github/workflows/ci.yml', 'package.json']) await writeFile(path.join(dir, file), '# Título\n');
        const score = await scoreRepository(dir);
        assert.ok(score.total < 50, String(score.total));
        assert.equal(score.verdict, 'NEEDS_REVIEW');
    });
});

test('evaluateSkills revisa las carpetas nativas y rechaza un skill sin contenido', async () => {
    await withTempRepo(async (dir) => {
        const write = async (folder, name, source) => {
            await mkdir(path.join(dir, folder, name), {recursive: true});
            await writeFile(path.join(dir, folder, name, 'SKILL.md'), source);
        };
        const steps = '1. Reproduce la falla con un caso mínimo y anota el resultado real que observas.\n2. Aísla la causa cambiando una sola cosa por vez y vuelve a ejecutar el caso.\n3. Corrige la causa, agrega una prueba que falle sin el cambio y ejecuta toda la suite.\n';
        const description = 'Busca la causa de una falla antes de corregirla. Úsala cuando una prueba falle.';
        await write('.agents/skills', 'bueno', `---\nname: "bueno"\ndescription: >-\n  ${description.replace('. ', '.\n  ')}\n---\n${steps}`);
        await write('.claude/skills', 'bueno', `---\nname: bueno\ndescription: ${description}\n---\n${steps}`);
        await write('skills', 'basura', '---\nname: basura\ndescription: x\n---\n## Procedimiento\nlorem ipsum\n## Restricciones\nlorem ipsum\n');
        await write('skills', 'otro', `---\nname: distinto\ndescription: ${description}\n---\n${steps}`);
        const {results} = await evaluateSkills(dir);
        assert.deepEqual(Object.fromEntries(results.map((r) => [r.path.replace('/SKILL.md', ''), `${r.verdict} ${r.score}`])), {
            '.agents/skills/bueno': 'PASS 100',
            '.claude/skills/bueno': 'PASS 100',
            'skills/basura': 'FAIL 25',
            'skills/otro': 'FAIL 75'
        });
    });
});

test('evaluateSkills evalúa las 7 skills proyectadas del propio KronForge con 100% PASS', async () => {
    const evalRes = await evaluateSkills(ROOT);
    assert.ok(evalRes.total >= 7);
    assert.equal(evalRes.passed, evalRes.total);
});

test('el CLI kronforge ejecuta score, audit y report --format md|json', async () => {
    const scoreRun = spawnSync(process.execPath, [CLI, 'score', ROOT, '--json'], {encoding: 'utf8'});
    assert.equal(scoreRun.status, 0);
    const scoreJson = JSON.parse(scoreRun.stdout);
    assert.ok(scoreJson.total >= 80);

    const auditRun = spawnSync(process.execPath, [CLI, 'audit', ROOT, '--json'], {encoding: 'utf8'});
    assert.equal(auditRun.status, 0);
    const auditJson = JSON.parse(auditRun.stdout);
    assert.equal(auditJson.protocol, 'AFP-004');

    const reportRun = spawnSync(process.execPath, [CLI, 'report', ROOT, '--format', 'md'], {encoding: 'utf8'});
    assert.equal(reportRun.status, 0);
    assert.ok(reportRun.stdout.includes('# KronForge Assurance Report'));
});
