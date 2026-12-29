import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {access, mkdir, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
    applyInstall,
    applyUninstall,
    detectRepository,
    rollbackInstall,
    runDoctor
} from '../scripts/api.mjs';
import {frontMatterProblems} from '../scripts/lib/front-matter.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts', 'cli.mjs');

async function withTempRepo(callback) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kronforge-c1-'));
    try {
        await callback(dir);
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
}

test('detectRepository identifica stacks Node/TS, Python y Go sin inventar comandos', async () => {
    await withTempRepo(async (dir) => {
        await writeFile(path.join(dir, 'package.json'), JSON.stringify({
            name: 'demo-ts',
            scripts: {test: 'node --test', build: 'tsc'},
            devDependencies: {typescript: '^5.0.0'}
        }));
        await writeFile(path.join(dir, 'tsconfig.json'), '{}');
        await mkdir(path.join(dir, '.github', 'workflows'), {recursive: true});

        const report = await detectRepository(dir);
        assert.equal(report.name, 'demo-ts');
        assert.ok(report.languages.includes('javascript'));
        assert.ok(report.languages.includes('typescript'));
        assert.equal(report.commands.test, 'npm test');
        assert.equal(report.commands.build, 'npm run build');
        assert.equal(report.ci.githubActions, true);
    });

    await withTempRepo(async (dir) => {
        await writeFile(path.join(dir, 'pyproject.toml'), '[tool.pytest.ini_options]\n[tool.ruff]\n');
        await writeFile(path.join(dir, 'go.mod'), 'module example.com/demo\n');

        const report = await detectRepository(dir);
        assert.ok(report.languages.includes('python'));
        assert.ok(report.languages.includes('go'));
        assert.equal(report.commands.test, 'pytest');
        assert.equal(report.commands.lint, 'ruff check .');
    });
});

test('init soporta dry-run, idempotencia, preserva AGENTS.md en brownfield y genera adaptadores', async () => {
    await withTempRepo(async (dir) => {
        await writeFile(path.join(dir, 'AGENTS.md'), '# Reglas propias existentes\n');
        await writeFile(path.join(dir, 'package.json'), JSON.stringify({name: 'brownfield-app', scripts: {test: 'vitest'}}));

        const dry = await applyInstall(dir, {init: true, profile: 'startup', dryRun: true});
        assert.equal(dry.applied, false);
        assert.equal(dry.dryRun, true);
        assert.ok(dry.plan.summary.create > 0);

        const first = await applyInstall(dir, {init: true, profile: 'startup', adapters: ['claude', 'cursor']});
        assert.equal(first.applied, true);
        assert.equal(await readFile(path.join(dir, 'AGENTS.md'), 'utf8'), '# Reglas propias existentes\n');
        const suggested = await readFile(path.join(dir, '.kronforge', 'AGENTS.suggested.md'), 'utf8');
        assert.ok(suggested.includes('npm test'));
        assert.ok(first.plan.preserved.some((item) => item.reason === 'index-not-linked'));
        const claudeAdapter = await readFile(path.join(dir, 'CLAUDE.md'), 'utf8');
        assert.ok(claudeAdapter.includes('AGENTS.md'));

        const second = await applyInstall(dir, {init: true, profile: 'startup', adapters: ['claude', 'cursor']});
        assert.equal(second.applied, true);
        assert.equal(second.plan.summary.create, 0);
        assert.equal(second.plan.summary.update, 0);
        assert.equal(second.plan.summary.conflict, 0);

        await writeFile(path.join(dir, 'AGENTS.md'), `# Reglas propias\n${suggested}`);
        const linked = await applyInstall(dir, {update: true});
        assert.equal(linked.plan.preserved.length, 0, 'el aviso cesa cuando AGENTS.md ya trae el índice');
    });
});

test('install selectivo, detección de deriva/conflictos, uninstall seguro, rollback y doctor funcionan de extremo a extremo', async () => {
    await withTempRepo(async (dir) => {
        const initRes = await applyInstall(dir, {init: true, profile: 'startup'});
        assert.equal(initRes.applied, true);

        const secRes = await applyInstall(dir, {packs: ['security', 'gitflow']});
        assert.equal(secRes.applied, true);
        assert.ok(secRes.lock.packs.some((p) => p.id === 'security'));
        assert.ok(secRes.lock.packs.some((p) => p.id === 'gitflow'));

        const driftedTarget = path.join(dir, '.kronforge', 'packs', 'security', 'security-audit.prompt.md');
        await writeFile(driftedTarget, '# Modificado por el equipo local\n');

        const doctorDrifted = await runDoctor(dir);
        assert.equal(doctorDrifted.healthy, true);
        assert.ok(doctorDrifted.issues.some((i) => i.code === 'LOCAL_DRIFT'));

        const blockedUpdate = await applyInstall(dir, {update: true});
        assert.equal(blockedUpdate.applied, false);
        assert.equal(blockedUpdate.blockedByConflicts, true);

        const uninstallRes = await applyUninstall(dir, ['security']);
        assert.equal(uninstallRes.applied, true);
        assert.equal(uninstallRes.plan.preserved.length, 1);
        assert.equal(await readFile(driftedTarget, 'utf8'), '# Modificado por el equipo local\n');

        const rollbackRes = await rollbackInstall(dir);
        assert.equal(rollbackRes.rolledBack, true);
        assert.ok(rollbackRes.lock.packs.some((p) => p.id === 'security'));
    });
});

const exists = (file) => access(file).then(() => true, () => false);
const listFiles = async (dir) => (await readdir(dir, {recursive: true, withFileTypes: true}))
    .filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
const skillFile = (dir, folder, name = 'systematic-debugging') => path.join(dir, folder, name, 'SKILL.md');
const LEGACY = '.kronforge/packs/testing/systematic-debugging.SKILL.md';

// Deja el repositorio como lo dejaba la 3.5.0: el skill dentro del pack y sin carpetas nativas.
async function asLegacyInstall(dir) {
    await applyInstall(dir, {init: true, profile: 'startup'});
    const lockFile = path.join(dir, '.kronforge/lock.json');
    const lock = JSON.parse(await readFile(lockFile, 'utf8'));
    const skill = lock.files.find((file) => file.target === '.agents/skills/systematic-debugging/SKILL.md');
    await writeFile(path.join(dir, LEGACY), await readFile(path.join(dir, skill.target)));
    lock.files = [...lock.files.filter((file) => !file.target.includes('/skills/')), {...skill, target: LEGACY}];
    delete lock.skillFolders;
    await writeFile(lockFile, JSON.stringify(lock));
    await rm(path.join(dir, '.agents'), {recursive: true});
    await rm(path.join(dir, '.claude'), {recursive: true});
}

test('los skills quedan en las carpetas que revisan los clientes, y .claude solo si se usa Claude Code', async () => {
    await withTempRepo(async (dir) => {
        await applyInstall(dir, {init: true, profile: 'startup'});
        const text = await readFile(skillFile(dir, '.agents/skills'), 'utf8');
        assert.equal(await readFile(skillFile(dir, '.claude/skills'), 'utf8'), text);
        assert.deepEqual(frontMatterProblems(text), []);
        assert.doesNotMatch(text, /## Procedencia/);

        await applyUninstall(dir, ['testing']);
        assert.equal(await exists(path.join(dir, '.agents')), false, 'no deben quedar carpetas vacías');
    });
    await withTempRepo(async (dir) => {
        await applyInstall(dir, {init: true, profile: 'startup', adapters: ['copilot']});
        await applyInstall(dir, {update: true});
        assert.equal(await exists(skillFile(dir, '.agents/skills')), true);
        assert.equal(await exists(path.join(dir, '.claude')), false, 'update recuerda la elección');
    });
});

test('ningún archivo instalado enlaza a algo que no se instaló', async () => {
    await withTempRepo(async (dir) => {
        await applyInstall(dir, {init: true, profile: 'enterprise'});
        const broken = [];
        for (const file of (await listFiles(dir)).filter((name) => /\.mdc?$/.test(name) && !name.includes('AGENTS'))) {
            const prose = (await readFile(file, 'utf8')).replace(/^```[\s\S]*?^```/gm, '');
            for (const [, target] of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
                if (/^(?:[a-z]+:|#)/i.test(target)) continue;
                if (!await exists(path.resolve(path.dirname(file), target.split('#')[0]))) broken.push(`${path.relative(dir, file)} → ${target}`);
            }
        }
        assert.deepEqual(broken, []);
    });
});

test('update mueve los skills de una instalación anterior y rollback los devuelve', async () => {
    await withTempRepo(async (dir) => {
        await asLegacyInstall(dir);
        assert.ok((await runDoctor(dir)).issues.some((issue) => issue.code === 'LEGACY_SKILL_PATH'));

        const updated = await applyInstall(dir, {update: true});
        assert.equal(updated.applied, true);
        assert.equal(await exists(path.join(dir, LEGACY)), false);
        assert.equal(await exists(skillFile(dir, '.claude/skills')), true);

        await rollbackInstall(dir);
        assert.equal(await exists(path.join(dir, LEGACY)), true);
        assert.equal(await exists(path.join(dir, '.claude')), false);
    });
});

test('update conserva el skill anterior si el equipo lo cambió', async () => {
    await withTempRepo(async (dir) => {
        await asLegacyInstall(dir);
        await writeFile(path.join(dir, LEGACY), 'Versión del equipo\n');

        const updated = await applyInstall(dir, {update: true});
        assert.equal(updated.applied, true);
        assert.deepEqual(updated.plan.preserved, [{target: LEGACY, reason: 'modified-locally'}]);
        assert.equal(await readFile(path.join(dir, LEGACY), 'utf8'), 'Versión del equipo\n');
    });
});

test('un skill propio con el mismo nombre se respeta y no bloquea la instalación', async () => {
    await withTempRepo(async (dir) => {
        const own = skillFile(dir, '.claude/skills');
        await mkdir(path.dirname(own), {recursive: true});
        await writeFile(own, 'Skill del equipo\n');

        const result = await applyInstall(dir, {init: true, profile: 'startup'});
        assert.equal(result.applied, true);
        assert.deepEqual(result.plan.preserved, [{target: '.claude/skills/systematic-debugging', reason: 'team-skill'}]);
        assert.equal(await exists(skillFile(dir, '.agents/skills')), true);

        await applyUninstall(dir, ['testing']);
        assert.equal(await readFile(own, 'utf8'), 'Skill del equipo\n');
    });
});

test('un clon con finales de línea de Windows no aparece modificado', async () => {
    await withTempRepo(async (dir) => {
        const {lock} = await applyInstall(dir, {init: true, profile: 'startup'});
        for (const {target} of lock.files) {
            const file = path.join(dir, target);
            await writeFile(file, (await readFile(file, 'utf8')).replace(/\n/g, '\r\n'));
        }
        assert.ok((await runDoctor(dir)).checkedFiles.every((file) => file.status === 'ok'));
        assert.equal((await applyInstall(dir, {update: true})).plan.summary.unchanged, lock.files.length);
    });
});

test('CLAUDE.md importa AGENTS.md y su índice nombra cada guía instalada, en todos los perfiles y con install', async () => {
    for (const options of [{init: true, profile: 'startup'}, {init: true, profile: 'opensource'}, {init: true, profile: 'enterprise'}, {packs: ['security']}]) {
        await withTempRepo(async (dir) => {
            await applyInstall(dir, options);
            assert.equal(await readFile(path.join(dir, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');

            const agents = await readFile(path.join(dir, 'AGENTS.md'), 'utf8');
            const packs = path.join(dir, '.kronforge/packs');
            const installed = (await listFiles(packs)).map((file) => path.relative(packs, file).replace(/\\/g, '/')).sort();
            const indexed = [...agents.matchAll(/^- \S.+: `([\w-]+\/[^`]+\.md)`$/gm)].map(([, file]) => file).sort();
            assert.deepEqual(indexed, installed);
            assert.doesNotMatch(agents, /undefined/);
        });
    }
});

test('el CLAUDE.md del equipo no se toca ni con --force, y se avisa si no importa AGENTS.md', async () => {
    for (const [text, missingImport] of [['# Reglas del equipo\n', true], ['Lee @AGENTS.md primero\n', false]]) {
        await withTempRepo(async (dir) => {
            await writeFile(path.join(dir, 'CLAUDE.md'), text);
            for (const extra of [{init: true, profile: 'startup'}, {init: true, profile: 'startup', force: true}, {update: true}]) {
                const result = await applyInstall(dir, extra);
                assert.equal(result.applied, true);
                assert.deepEqual(result.plan.preserved, [{target: 'CLAUDE.md', reason: 'team-file', missingImport}]);
                assert.equal(await readFile(path.join(dir, 'CLAUDE.md'), 'utf8'), text);
            }
        });
    }
});

test('update retira .codex/AGENTS.md y agrega CLAUDE.md a una instalación anterior', async () => {
    await withTempRepo(async (dir) => {
        await asLegacyInstall(dir);
        const lockFile = path.join(dir, '.kronforge/lock.json');
        const lock = JSON.parse(await readFile(lockFile, 'utf8'));
        const claude = lock.files.find((file) => file.target === 'CLAUDE.md');
        await mkdir(path.join(dir, '.codex'));
        await writeFile(path.join(dir, '.codex/AGENTS.md'), await readFile(path.join(dir, 'CLAUDE.md')));
        await rm(path.join(dir, 'CLAUDE.md'));
        lock.adapters = ['codex'];
        lock.files = [...lock.files.filter((file) => file !== claude), {...claude, target: '.codex/AGENTS.md', packId: 'adapter:codex'}];
        await writeFile(lockFile, JSON.stringify(lock));

        await applyInstall(dir, {update: true});
        assert.equal(await exists(path.join(dir, '.codex')), false);
        assert.equal(await exists(path.join(dir, 'CLAUDE.md')), true);
    });
});

test('el CLI ejecuta detect, packs, init --dry-run y doctor con salida JSON válida', async () => {
    await withTempRepo(async (dir) => {
        await writeFile(path.join(dir, 'Cargo.toml'), '[package]\nname = "demo-rs"\n');

        const packsRun = spawnSync(process.execPath, [CLI, 'packs', '--json'], {encoding: 'utf8'});
        assert.equal(packsRun.status, 0);
        const packsJson = JSON.parse(packsRun.stdout);
        assert.ok(packsJson.profiles.length >= 3);
        assert.ok(packsJson.packs.length >= 7);

        const detectRun = spawnSync(process.execPath, [CLI, 'detect', dir, '--json'], {encoding: 'utf8'});
        assert.equal(detectRun.status, 0);
        const detectJson = JSON.parse(detectRun.stdout);
        assert.ok(detectJson.languages.includes('rust'));
        assert.equal(detectJson.commands.test, 'cargo test');

        const initRun = spawnSync(process.execPath, [CLI, 'init', dir, '--profile', 'opensource', '--json'], {encoding: 'utf8'});
        assert.equal(initRun.status, 0);
        const initJson = JSON.parse(initRun.stdout);
        assert.equal(initJson.applied, true);

        const doctorRun = spawnSync(process.execPath, [CLI, 'doctor', dir, '--json'], {encoding: 'utf8'});
        assert.equal(doctorRun.status, 0);
        const doctorJson = JSON.parse(doctorRun.stdout);
        assert.equal(doctorJson.healthy, true);
        assert.equal(doctorJson.profile, 'opensource');
    });
});
