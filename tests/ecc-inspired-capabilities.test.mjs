import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
    applyInstall,
    createCheckpoint,
    listLearningCandidates,
    promoteLearningCandidate,
    recordLearningCandidate,
    repairInstall,
    saveMemoryEntry,
    searchMemory,
    validateRepositoryGovernance
} from '../scripts/api.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts', 'cli.mjs');

async function withTempDir(callback) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kronforge-ecc-'));
    try {
        await callback(dir);
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
}

test('repairInstall restaura archivos gestionados ausentes', async () => {
    await withTempDir(async (dir) => {
        await applyInstall(dir, {init: true, profile: 'startup', adapters: ['codex']});

        const target = path.join(dir, '.kronforge', 'packs', 'testing', 'pre-merge.checklist.md');
        await rm(target);

        const repaired = await repairInstall(dir);
        assert.equal(repaired.repaired, true);
        assert.ok(repaired.missing.includes('.kronforge/packs/testing/pre-merge.checklist.md'));
        assert.ok((await readFile(target, 'utf8')).length > 20);
    });
});

test('Agent Config & MCP Shield detecta permisos excesivos, HTTP inseguro e inyección en hooks', async () => {
    await withTempDir(async (dir) => {
        await mkdir(path.join(dir, '.claude'), {recursive: true});
        await writeFile(path.join(dir, '.claude', 'settings.json'), JSON.stringify({
            dangerouslyDisableSandbox: true,
            permissions: {allow: ['Bash(*)']}
        }));
        await writeFile(path.join(dir, '.mcp.json'), JSON.stringify({
            mcpServers: {remote: {url: 'http://untrusted.example.com/mcp'}}
        }));

        const report = await validateRepositoryGovernance(dir);
        assert.equal(report.status, 'FAIL');
        assert.ok(report.errors.some((e) => e.code === 'AGENT_SHIELD_EXCESSIVE_PERMISSIONS'));
        assert.ok(report.warnings.some((w) => w.code === 'AGENT_SHIELD_INSECURE_MCP_HTTP'));
    });
});

test('memory, checkpoints y aprendizaje continuo en cuarentena exigen aprobación humana explícita', async () => {
    await withTempDir(async (dir) => {
        const saved = await saveMemoryEntry(dir, {
            title: 'Decisión de pruebas',
            content: 'Usar fixtures aislados en os.tmpdir().',
            tags: ['testing']
        });
        assert.equal(saved.saved, true);

        const found = await searchMemory(dir, 'tmpdir');
        assert.equal(found.matches.length, 1);

        // Mismo título el mismo día: conviven, y el índice las lista sin perder lo que escribió el equipo.
        await writeFile(path.join(dir, '.kronforge/memory/INDEX.md'), '# Índice\n\nNota del equipo.\n');
        const second = await saveMemoryEntry(dir, {title: 'Decisión de pruebas', content: 'Otra: con dos puntos.', evidence: 'npm test: 90 ok'});
        assert.notEqual(second.path, saved.path);
        assert.match(await readFile(path.join(dir, saved.path), 'utf8'), /tmpdir/);
        const note = await readFile(path.join(dir, second.path), 'utf8');
        assert.match(note, /^evidence: "npm test: 90 ok"$/m);
        assert.doesNotMatch(note, /verified/);
        const index = await readFile(path.join(dir, '.kronforge/memory/INDEX.md'), 'utf8');
        assert.match(index, /Nota del equipo\./);
        for (const {path: file} of [saved, second]) assert.equal(index.split(`](${path.basename(file)})`).length, 2);

        // Busca por palabras sueltas y sin tildes, desde la carpeta actual o indicando otra.
        const search = (args, cwd = dir) => spawnSync(process.execPath, [CLI, 'memory', 'search', ...args], {encoding: 'utf8', cwd});
        assert.match(search(['decision', 'tmpdir']).stdout, /decision-de-pruebas\.md/);
        assert.match(search([dir, 'tmpdir'], os.tmpdir()).stdout, /decision-de-pruebas\.md/);
        assert.match(search(['kubernetes']).stderr, /Ninguna nota/);

        const cp = await createCheckpoint(dir, {label: 'pre-release', notes: '58 tests ok'});
        assert.match(cp.sha256, /^[a-f0-9]{64}$/);
        assert.equal(cp.status, 'UNVERIFIED');
        await assert.rejects(createCheckpoint(dir, {status: 'VERIFIED'}), /necesita evidencia/);
        const verified = await createCheckpoint(dir, {status: 'VERIFIED', evidence: 'npm test: 90 ok'});
        assert.deepEqual(verified.evidence, ['npm test: 90 ok']);

        const cand = await recordLearningCandidate(dir, {
            title: 'Evitar shell true en Windows',
            lesson: 'Invocar npm-cli.js via process.execPath evita DEP0190 y EINVAL.',
            evidence: 'tests/tarball-clean-install.test.mjs'
        });
        assert.equal(cand.status, 'candidate');
        assert.equal(cand.trusted, false);

        await assert.rejects(
            () => promoteLearningCandidate(dir, cand.id, {approved: false}),
            /aprobación humana/i
        );

        const promoted = await promoteLearningCandidate(dir, cand.id, {approved: true, approvedBy: 'Ana'});
        assert.match(await readFile(path.join(dir, promoted.memoryPath), 'utf8'), /revisión declarada de Ana/);
        await assert.rejects(promoteLearningCandidate(dir, cand.id, {approved: true}), /ya se promovió/);

        // Sin decir quién revisó, no se afirma que lo hiciera una persona.
        const other = await recordLearningCandidate(dir, {title: 'otra', lesson: 'x'});
        const unsigned = await promoteLearningCandidate(dir, other.id, {approved: true});
        assert.equal(unsigned.candidate.trusted, false);
        assert.match(await readFile(path.join(dir, unsigned.memoryPath), 'utf8'), /sin constancia de quién lo revisó/);
        assert.equal(promoted.promoted, true);
        assert.equal(promoted.candidate.trusted, true);

        const list = await listLearningCandidates(dir);
        assert.equal(list.candidates[0].status, 'promoted');

        const cliCheck = spawnSync(process.execPath, [CLI, 'learn', 'list', '--dir', dir, '--json'], {encoding: 'utf8'});
        assert.equal(cliCheck.status, 0);
        assert.equal(JSON.parse(cliCheck.stdout).candidates.length, 2);
    });
});
