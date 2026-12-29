import {createHash} from 'node:crypto';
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
    runDetectedCommands,
    runDoctor
} from '../scripts/api.mjs';
import {frontMatterProblems} from '../scripts/lib/front-matter.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts', 'cli.mjs');

async function withTempRepo(callback) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kronforge-c1-'));
    try {
        return await callback(dir);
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

// Crea los archivos en un repositorio temporal y devuelve lo que detecta KronForge.
const detectIn = (files) => withTempRepo(async (dir) => {
    for (const [target, content] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(dir, target)), {recursive: true});
        await writeFile(path.join(dir, target), content);
    }
    return detectRepository(dir);
});

test('detecta el comando de pruebas según el gestor y el ejecutor reales', async () => {
    const pytest = '[tool.pytest.ini_options]\n';
    const js = (extra = {}) => JSON.stringify({scripts: {test: 'x', lint: 'x'}, ...extra});
    const cases = [
        ['uv por lockfile', {'pyproject.toml': `${pytest}[tool.ruff]\n`, 'uv.lock': ''}, {test: 'uv run pytest', lint: 'uv run ruff check .'}],
        ['uv por configuración', {'pyproject.toml': `${pytest}[tool.uv]\n`}, {test: 'uv run pytest'}],
        ['Poetry', {'pyproject.toml': `[tool.poetry]\n${pytest}`}, {test: 'poetry run pytest'}],
        ['Django', {'requirements.txt': 'django\n', 'manage.py': ''}, {test: 'python manage.py test'}],
        ['Django con uv', {'pyproject.toml': '', 'uv.lock': '', 'manage.py': ''}, {test: 'uv run python manage.py test'}],
        ['pytest en requirements-dev', {'requirements.txt': '', 'requirements-dev.txt': 'pytest==9\n'}, {test: 'pytest'}],
        ['unittest aunque se configure pytest', {'pyproject.toml': pytest, 'tests/test_a.py': 'import unittest\nclass A(unittest.TestCase): pass\n'}, {test: 'python -m unittest discover -s tests'}],
        ['Python sin pruebas', {'requirements.txt': 'flask\n'}, {}],
        ['pnpm por packageManager', {'package.json': js({packageManager: 'pnpm@10.0.0'})}, {test: 'pnpm test', lint: 'pnpm lint'}],
        ['Bun usa el script', {'package.json': js(), 'bun.lock': ''}, {test: 'bun run test', lint: 'bun run lint'}],
        ['script de relleno de npm y BOM', {'package.json': `\uFEFF${JSON.stringify({scripts: {test: 'echo "Error: no test specified" && exit 1', build: 'x'}})}`}, {build: 'npm run build'}]
    ];
    for (const [name, files, expected] of cases) assert.deepEqual((await detectIn(files)).commands, expected, name);
});

test('en un monorepo detecta cada componente con su carpeta y omite lo que no lo es', async () => {
    const js = '{"scripts":{"test":"x"}}';
    const report = await detectIn({
        'README.md': '# m',
        'backend/api/pyproject.toml': '[project]\ndependencies = ["pytest"]\n',
        'backend/api/uv.lock': '',
        'frontend/package.json': js,
        'node_modules/x/package.json': js,
        'frontend/node_modules/x/package.json': js,
        'examples/demo/package.json': js,
        'entorno/pyvenv.cfg': '',
        'entorno/lib/package.json': js,
        'otro-repo/.git/HEAD': '',
        'otro-repo/package.json': js,
        '.oculta/package.json': js
    });
    assert.deepEqual(report.commands, {});
    assert.deepEqual(report.packages, [
        {path: 'backend/api', languages: ['python'], packageManagers: ['uv'], commands: {test: 'uv run pytest'}},
        {path: 'frontend', languages: ['javascript'], packageManagers: ['npm'], commands: {test: 'npm test'}}
    ]);
    assert.deepEqual(report.languages, ['javascript', 'python']);
    assert.equal(report.signals.testsDir, true);

    // Las pruebas de la raíz de un workspace ya cubren a sus miembros; sin ellas, cada uno usa el gestor de la raíz.
    const workspace = (root) => detectIn({'package.json': root, 'pnpm-workspace.yaml': '', 'pnpm-lock.yaml': '', 'packages/a/package.json': js});
    assert.deepEqual((await workspace(js)).packages, []);
    assert.deepEqual((await workspace('{}')).packages.map((item) => item.commands), [{test: 'pnpm test'}]);
});

test('AGENTS.md solo da por ejecutado lo que se ejecutó, y deja de hacerlo si el comando cambia', async () => {
    await withTempRepo(async (dir) => {
        const agents = async () => {
            await applyInstall(dir, {update: true});
            return readFile(path.join(dir, 'AGENTS.md'), 'utf8');
        };
        const manifest = (scripts) => writeFile(path.join(dir, 'package.json'), JSON.stringify({scripts}));
        await manifest({test: 'node -e ""', lint: 'node -e "process.exit(3)"', build: 'node -e ""'});
        await mkdir(path.join(dir, 'web'));
        await writeFile(path.join(dir, 'web/package.json'), '{"scripts":{"test":"node -e \\"\\""}}');
        await applyInstall(dir, {init: true, profile: 'startup'});
        const before = await agents();
        assert.match(before, /- \*\*test\*\* `npm test`\n/);
        assert.match(before, /- Desde `web\/`: \*\*test\*\* `npm test`\n/);
        assert.doesNotMatch(before, /ejecutado con éxito|verificad/i);

        assert.deepEqual((await runDetectedCommands(dir, {names: ['test'], dryRun: true})).runs.map((run) => run.path), ['.', 'web']);
        assert.equal(await agents(), before, 'dry-run no anota nada');
        await assert.rejects(runDetectedCommands(dir, {names: ['dev']}), /No se admite: dev/);

        const {runs, recorded} = await runDetectedCommands(dir, {names: ['test', 'lint']});
        assert.equal(recorded, true);
        assert.deepEqual(runs.map((run) => [run.path, run.name, run.ok]), [['.', 'test', true], ['.', 'lint', false], ['web', 'test', true]]);
        const after = await agents();
        assert.match(after, /- \*\*test\*\* `npm test` \(ejecutado con éxito el \d{4}-\d\d-\d\d\)/);
        assert.match(after, /- \*\*lint\*\* `npm run lint` \(falló el .*código/);
        assert.match(after, /- \*\*build\*\* `npm run build`\n/);
        assert.match(after, /Desde `web\/`: \*\*test\*\* `npm test` \(ejecutado con éxito/);

        await writeFile(path.join(dir, 'pnpm-lock.yaml'), '');
        assert.match(await agents(), /- \*\*test\*\* `pnpm test`\n/);
    });
});

test('init soporta dry-run, idempotencia, agrega solo un bloque al AGENTS.md del equipo y genera adaptadores', async () => {
    await withTempRepo(async (dir) => {
        await writeFile(path.join(dir, 'AGENTS.md'), '# Reglas propias existentes\n');
        await writeFile(path.join(dir, 'package.json'), JSON.stringify({name: 'brownfield-app', scripts: {test: 'vitest'}}));

        const dry = await applyInstall(dir, {init: true, profile: 'startup', dryRun: true});
        assert.equal(dry.applied, false);
        assert.equal(dry.dryRun, true);
        assert.ok(dry.plan.summary.create > 0);

        const first = await applyInstall(dir, {init: true, profile: 'startup', adapters: ['claude', 'cursor']});
        assert.equal(first.applied, true);
        const agents = await readFile(path.join(dir, 'AGENTS.md'), 'utf8');
        assert.ok(agents.startsWith('# Reglas propias existentes\n\n<!-- kronforge:inicio'));
        assert.ok(agents.includes('testing/unit-tests.prompt.md'));
        assert.ok(!agents.includes('npm test'), 'no repite comandos ni reglas en un archivo del equipo');
        const claudeAdapter = await readFile(path.join(dir, 'CLAUDE.md'), 'utf8');
        assert.ok(claudeAdapter.includes('AGENTS.md'));

        const second = await applyInstall(dir, {init: true, profile: 'startup', adapters: ['claude', 'cursor']});
        assert.equal(second.applied, true);
        assert.equal(second.plan.summary.create, 0);
        assert.equal(second.plan.summary.update, 0);
        assert.equal(second.plan.summary.conflict, 0);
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

        const update = await applyInstall(dir, {update: true});
        assert.equal(update.applied, true);
        assert.deepEqual(update.plan.conflicts, [{target: '.kronforge/packs/security/security-audit.prompt.md', reason: 'modified-locally'}]);
        assert.equal(await readFile(driftedTarget, 'utf8'), '# Modificado por el equipo local\n');
        assert.ok((await runDoctor(dir)).issues.some((i) => i.code === 'LOCAL_DRIFT'), 'la deriva se sigue informando');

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
            assert.match(await readFile(path.join(dir, 'CLAUDE.md'), 'utf8'), /^<!-- kronforge:inicio.*-->\n@AGENTS\.md\n<!-- kronforge:fin -->\n$/);

            const agents = await readFile(path.join(dir, 'AGENTS.md'), 'utf8');
            const packs = path.join(dir, '.kronforge/packs');
            const installed = (await listFiles(packs)).map((file) => path.relative(packs, file).replace(/\\/g, '/')).sort();
            const indexed = [...agents.matchAll(/^- \S.+: `([\w-]+\/[^`]+\.md)`$/gm)].map(([, file]) => file).sort();
            assert.deepEqual(indexed, installed);
            assert.doesNotMatch(agents, /undefined/);
        });
    }
});

test('lo que el equipo escribe fuera del bloque se conserva, también con --force', async () => {
    await withTempRepo(async (dir) => {
        const agents = path.join(dir, 'AGENTS.md');
        const claude = path.join(dir, 'CLAUDE.md');
        await writeFile(claude, '# Reglas del equipo\n');
        await applyInstall(dir, {init: true, profile: 'startup'});
        assert.match(await readFile(claude, 'utf8'), /^# Reglas del equipo\n\n<!-- kronforge:inicio.*-->\n@AGENTS\.md\n/);

        await writeFile(agents, `# Antes\n\n${await readFile(agents, 'utf8')}\n- Regla: usar pnpm.\n`);
        for (const options of [{update: true}, {packs: ['security']}, {packs: ['gitflow'], force: true}]) {
            const result = await applyInstall(dir, options);
            assert.equal(result.applied, true);
            assert.deepEqual(result.plan.conflicts, []);
        }
        const text = await readFile(agents, 'utf8');
        assert.ok(text.startsWith('# Antes\n\n<!-- kronforge:inicio') && text.endsWith('<!-- kronforge:fin -->\n\n- Regla: usar pnpm.\n'));
        assert.ok(text.includes('security/security-audit.prompt.md') && text.includes('gitflow/repository-state.protocol.md'));
        assert.ok(text.includes('## Reglas operativas'), 'un archivo creado por KronForge conserva su contenido completo');

        await applyUninstall(dir, ['security']);
        assert.doesNotMatch(await readFile(agents, 'utf8'), /security\/|undefined/);
        await applyUninstall(dir, ['agents-first', 'testing', 'gitflow']);
        assert.equal(await readFile(agents, 'utf8'), '# Antes\n\n\n- Regla: usar pnpm.\n');
        assert.equal(await readFile(claude, 'utf8'), '# Reglas del equipo\n');
        assert.equal(await exists(path.join(dir, '.kronforge/lock.json')), false);
    });
});

test('una instalación de la 3.5.0 pasa a bloque sin perder ediciones, y rollback la devuelve exacta', async () => {
    for (const [name, note, later] of [['intacta', '', ''], ['editada', '- Nota del equipo\n', ''], ['intacta con nota posterior', '', '\n- Nota posterior\n']]) {
        await withTempRepo(async (dir) => {
            // La 3.5.0 anotaba en el lock la huella del archivo entero.
            await applyInstall(dir, {init: true, profile: 'startup'});
            const lockFile = path.join(dir, '.kronforge/lock.json');
            const lock = JSON.parse(await readFile(lockFile, 'utf8'));
            const old = {};
            for (const entry of lock.files.filter((file) => file.block)) {
                const text = `# ${entry.target} de la 3.5.0\n`;
                Object.assign(entry, {sha256: createHash('sha256').update(text).digest('hex'), block: undefined, created: undefined});
                old[entry.target] = text + note;
                await writeFile(path.join(dir, entry.target), old[entry.target]);
            }
            await writeFile(lockFile, JSON.stringify(lock));

            assert.deepEqual((await applyInstall(dir, {update: true})).plan.conflicts, []);
            for (const [target, text] of Object.entries(old)) {
                const updated = await readFile(path.join(dir, target), 'utf8');
                assert.ok(updated.startsWith(note ? `${text}\n<!-- kronforge:inicio` : '<!-- kronforge:inicio'), name);
                await writeFile(path.join(dir, target), updated + later);
            }
            await rollbackInstall(dir);
            for (const [target, text] of Object.entries(old)) {
                assert.equal(await readFile(path.join(dir, target), 'utf8'), text + later, `${name}: ${target}`);
            }
        });
    }
});

test('un bloque editado, quitado o roto se respeta y no detiene el resto', async () => {
    const cases = [
        ['modified-locally', (text) => text.replace('@AGENTS.md', '@AGENTS.md\n@docs/equipo.md')],
        ['block-removed', () => '# Sin KronForge\n'],
        ['broken-block', (text) => text.replace('<!-- kronforge:fin -->', '')],
        ['broken-block', (text) => text + text]
    ];
    for (const [reason, change] of cases) {
        await withTempRepo(async (dir) => {
            const claude = path.join(dir, 'CLAUDE.md');
            await applyInstall(dir, {init: true, profile: 'startup'});
            const edited = change(await readFile(claude, 'utf8'));
            await writeFile(claude, edited);

            const result = await applyInstall(dir, {packs: ['security']});
            assert.equal(result.applied, true);
            assert.deepEqual(result.plan.conflicts, [{target: 'CLAUDE.md', reason}]);
            assert.equal(await readFile(claude, 'utf8'), edited);
            assert.equal(await exists(path.join(dir, '.kronforge/packs/security')), true);
            assert.ok((await runDoctor(dir)).issues.some((issue) => issue.target === 'CLAUDE.md'));

            const forced = await applyInstall(dir, {update: true, force: true});
            const after = await readFile(claude, 'utf8');
            if (reason === 'broken-block') assert.equal(after, edited, 'sin marcas claras no se escribe ni con --force');
            else assert.ok(after.includes('\n@AGENTS.md\n<!-- kronforge:fin -->') && !forced.plan.conflicts.length);
        });
    }
});

test('un CLAUDE.md que ya importa AGENTS.md no se toca', async () => {
    await withTempRepo(async (dir) => {
        await writeFile(path.join(dir, 'CLAUDE.md'), 'Lee @AGENTS.md primero\n');
        const {plan, lock} = await applyInstall(dir, {init: true, profile: 'startup'});
        assert.equal(await readFile(path.join(dir, 'CLAUDE.md'), 'utf8'), 'Lee @AGENTS.md primero\n');
        assert.ok(![...plan.operations, ...lock.files].some((item) => item.target === 'CLAUDE.md'));
    });
});

test('uninstall y rollback dejan el repositorio byte a byte como estaba', async () => {
    const ORIGINALS = {
        'sin archivos': {},
        'vacío': {'AGENTS.md': '', 'CLAUDE.md': ''},
        'sin salto final': {'AGENTS.md': '# Reglas', 'CLAUDE.md': '# Notas', 'GEMINI.md': '# G', '.github/copilot-instructions.md': '# C'},
        'LF y líneas en blanco': {'AGENTS.md': '# Reglas\n\n\n', 'CLAUDE.md': '\n# Notas\n'},
        'CRLF': {'AGENTS.md': '# Reglas\r\n\r\nUno\r\n', 'CLAUDE.md': '# Notas\r\n'},
        'latin1 y BOM': {'AGENTS.md': Buffer.from([0x23, 0x20, 0xf1, 0xe9, 0x0a]), 'CLAUDE.md': Buffer.from([0xef, 0xbb, 0xbf, 0x23, 0x41])}
    };
    // Un skill idéntico que el equipo ya tenía sigue siendo suyo.
    const skill = await withTempRepo(async (dir) => {
        await applyInstall(dir, {init: true, profile: 'startup'});
        return readFile(skillFile(dir, '.claude/skills'));
    });
    ORIGINALS['skill idéntico'] = {'.claude/skills/systematic-debugging/SKILL.md': skill};

    const snapshot = async (dir) => Object.fromEntries(await Promise.all((await listFiles(dir)).sort()
        .map(async (file) => [path.relative(dir, file).replace(/\\/g, '/'), (await readFile(file)).toString('hex')])));

    await Promise.all(Object.entries(ORIGINALS).flatMap(([name, files]) => ['uninstall', 'rollback'].map((way) => withTempRepo(async (dir) => {
        for (const [target, content] of Object.entries({'package.json': '{"name":"b"}', ...files})) {
            await mkdir(path.dirname(path.join(dir, target)), {recursive: true});
            await writeFile(path.join(dir, target), content);
        }
        const before = await snapshot(dir);
        await applyInstall(dir, {init: true, profile: 'enterprise'});
        const installed = await snapshot(dir);

        if (way === 'rollback') {
            await applyUninstall(dir, ['security']);
            await rollbackInstall(dir);
            assert.deepEqual(await snapshot(dir), installed, `${name}: rollback de uninstall parcial`);
            await rollbackInstall(dir);
            assert.deepEqual(await snapshot(dir), before, `${name}: rollback del primer init`);
        } else {
            const lock = JSON.parse(await readFile(path.join(dir, '.kronforge/lock.json'), 'utf8'));
            await applyUninstall(dir, lock.packs.map((pack) => pack.id));
            const after = Object.fromEntries(Object.entries(await snapshot(dir)).filter(([file]) => !file.startsWith('.kronforge/history/')));
            assert.deepEqual(after, before, `${name}: uninstall completo`);
            await rollbackInstall(dir);
            assert.deepEqual(await snapshot(dir), installed, `${name}: rollback de uninstall completo`);
        }
    }))));
});

test('rollback conserva lo que el equipo escribió después de instalar', async () => {
    await withTempRepo(async (dir) => {
        const agents = path.join(dir, 'AGENTS.md');
        const guide = path.join(dir, '.kronforge/packs/testing/unit-tests.prompt.md');
        await writeFile(agents, '# Reglas\n');
        await applyInstall(dir, {init: true, profile: 'startup'});
        await writeFile(agents, `${await readFile(agents, 'utf8')}\n- Regla nueva.\n`);
        await writeFile(guide, 'Versión del equipo\n');

        const {preserved} = await rollbackInstall(dir);
        assert.equal(await readFile(agents, 'utf8'), '# Reglas\n\n\n- Regla nueva.\n');
        assert.equal(await readFile(guide, 'utf8'), 'Versión del equipo\n');
        assert.deepEqual(preserved, [{target: '.kronforge/packs/testing/unit-tests.prompt.md', reason: 'modified-locally'}]);
    });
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
