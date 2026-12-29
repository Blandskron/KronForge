import {access, lstat, readdir, readFile} from 'node:fs/promises';
import path from 'node:path';

async function fileExists(target) {
    try {
        await access(target);
        return true;
    } catch {
        return false;
    }
}

async function isDir(target) {
    try {
        const stat = await lstat(target);
        return stat.isDirectory();
    } catch {
        return false;
    }
}

async function readJsonSafe(target) {
    try {
        return JSON.parse((await readFile(target, 'utf8')).replace(/^\uFEFF/, ''));
    } catch {
        return null;
    }
}

async function readTextSafe(target) {
    try {
        return await readFile(target, 'utf8');
    } catch {
        return null;
    }
}

const SCRIPT_KEYS = ['test', 'test:ci', 'lint', 'build', 'dev', 'start', 'validate', 'quality', 'typecheck'];
const LOCKFILES = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun'], ['package-lock.json', 'npm']];

async function detectJavaScript(dir, entries, parent) {
    const pkg = await readJsonSafe(path.join(dir, 'package.json'));
    if (!pkg) return null;
    const deps = {...pkg.dependencies, ...pkg.devDependencies};
    const manager = /^(npm|pnpm|yarn|bun)@/.exec(pkg.packageManager)?.[1]
        || LOCKFILES.find(([file]) => entries.has(file))?.[1]
        || (parent?.workspace && parent.manager)
        || 'npm';
    const commands = {};
    for (const key of SCRIPT_KEYS) {
        const script = pkg.scripts?.[key];
        // `npm init` deja un script de pruebas que solo falla.
        if (!script || /no test specified/.test(script)) continue;
        // `bun test` es el ejecutor propio de Bun, no el script del proyecto.
        const direct = manager === 'npm' ? key === 'test' : manager !== 'bun';
        commands[key] = direct ? `${manager} ${key}` : `${manager} run ${key}`;
    }
    return {
        kind: 'javascript',
        manager,
        name: pkg.name,
        workspace: Boolean(pkg.workspaces) || entries.has('pnpm-workspace.yaml'),
        languages: entries.has('tsconfig.json') || deps.typescript ? ['javascript', 'typescript'] : ['javascript'],
        frameworks: [
            ['next', 'nextjs'],
            ['react', 'react'],
            ['vue', 'vue'],
            ['svelte', 'svelte'],
            ['astro', 'astro'],
            ['express', 'express'],
            ['fastify', 'fastify'],
            ['@nestjs/core', 'nestjs']
        ].filter(([dep]) => deps[dep]).map(([, label]) => label),
        commands
    };
}

// Sin pytest declarado, las propias pruebas dicen con qué se ejecutan.
async function pythonTestImports(dir) {
    const files = (await readdir(path.join(dir, 'tests')).catch(() => [])).filter((file) => /^test_.*\.py$/.test(file)).slice(0, 50);
    const texts = await Promise.all(files.map((file) => readTextSafe(path.join(dir, 'tests', file))));
    if (texts.some((text) => /^\s*(?:import|from) pytest\b/m.test(text || ''))) return 'pytest';
    return texts.some((text) => /\bunittest\b/.test(text || '') && /TestCase\b/.test(text)) ? 'python -m unittest discover -s tests' : null;
}

async function detectPython(dir, entries, parent) {
    if (!['pyproject.toml', 'requirements.txt', 'setup.py'].some((file) => entries.has(file))) return null;
    const pyproject = await readTextSafe(path.join(dir, 'pyproject.toml')) || '';
    const requirements = (await Promise.all([...entries].filter((file) => /^requirements.*\.txt$/.test(file))
        .map((file) => readTextSafe(path.join(dir, file))))).join('\n');
    // `[tool.pytest]` solo configura: no dice que pytest esté instalado ni que las pruebas lo usen.
    const configuresPytest = pyproject.includes('[tool.pytest');
    const declares = (tool) => pyproject.replace(/^\[tool\.pytest.*$/gm, '').includes(tool) || new RegExp(`^${tool}\\b`, 'm').test(requirements);

    const manager = entries.has('uv.lock') || /^\[tool\.uv[.\]]/m.test(pyproject) || (parent?.workspace && parent.manager === 'uv') ? 'uv'
        : entries.has('poetry.lock') || pyproject.includes('[tool.poetry]') ? 'poetry' : 'pip';
    const run = manager === 'pip' ? '' : `${manager} run `;
    const test = declares('pytest') || entries.has('pytest.ini') ? 'pytest'
        : entries.has('manage.py') && !configuresPytest ? 'python manage.py test'
            : await pythonTestImports(dir) || (configuresPytest ? 'pytest' : null);
    const commands = {};
    if (test) commands.test = run + test;
    if (declares('ruff') || entries.has('ruff.toml') || entries.has('.ruff.toml')) commands.lint = `${run}ruff check .`;
    return {
        kind: 'python',
        manager,
        workspace: pyproject.includes('[tool.uv.workspace]'),
        languages: ['python'],
        frameworks: entries.has('manage.py') ? ['django'] : [],
        commands
    };
}

function detectCompiled(entries) {
    const found = [];
    const add = (kind, manager, commands) => found.push({kind, manager, workspace: true, languages: [kind], frameworks: [], commands});
    if (entries.has('go.mod')) add('go', 'go', {test: 'go test ./...', build: 'go build ./...'});
    if (entries.has('Cargo.toml')) add('rust', 'cargo', {test: 'cargo test', build: 'cargo build'});
    if (entries.has('pom.xml')) add('java', 'maven', {test: 'mvn test'});
    else if (entries.has('build.gradle') || entries.has('build.gradle.kts')) add('java', 'gradle', {test: './gradlew test'});
    if ([...entries].some((entry) => entry.endsWith('.csproj') || entry.endsWith('.sln'))) {
        add('csharp', 'dotnet', {test: 'dotnet test', build: 'dotnet build'});
    }
    if (entries.has('composer.json')) add('php', 'composer', {});
    if (entries.has('Gemfile')) add('ruby', 'bundler', {});
    return found;
}

const unique = (values) => [...new Set(values)];

// Proyectos de una carpeta, uno por lenguaje. `parents` son los de las carpetas que la contienen.
async function detectProjects(dir, entries, parents = new Map()) {
    return [
        await detectJavaScript(dir, entries, parents.get('javascript')),
        await detectPython(dir, entries, parents.get('python')),
        ...detectCompiled(entries)
    ].filter(Boolean);
}

// Si dos lenguajes ofrecen el mismo comando, vale el del primero.
function mergeCommands(projects) {
    const merged = Object.assign({}, ...projects.map((project) => project.commands).reverse());
    return Object.fromEntries(SCRIPT_KEYS.filter((key) => merged[key]).map((key) => [key, merged[key]]));
}

const MAX_DEPTH = 3;
const NOT_COMPONENTS = new Set([
    'node_modules', 'vendor', 'third_party', 'dist', 'build', 'out', 'target', 'coverage', '__pycache__', 'site-packages',
    'examples', 'example', 'samples', 'fixtures', 'templates', 'tests', 'test', '__tests__'
]);

// Busca componentes con su propio manifiesto. No entra en dependencias, ejemplos, entornos virtuales ni otros repositorios.
async function findPackages(root, rootProjects) {
    const languages = [];
    const frameworks = [];
    const managers = [];
    const packages = [];

    async function visit(dir, depth, parents) {
        const children = await readdir(dir, {withFileTypes: true}).catch(() => []);
        await Promise.all(children.map(async (child) => {
            if (!child.isDirectory() || child.name.startsWith('.') || NOT_COMPONENTS.has(child.name)) return;
            const target = path.join(dir, child.name);
            const entries = new Set(await readdir(target).catch(() => []));
            if (entries.has('.git') || entries.has('pyvenv.cfg')) return;

            // Un comando de pruebas en la raíz de un workspace ya cubre a sus miembros.
            const projects = (await detectProjects(target, entries, parents))
                .filter(({kind}) => !(parents.get(kind)?.workspace && parents.get(kind).commands.test));
            const commands = mergeCommands(projects);
            languages.push(...projects.flatMap((project) => project.languages));
            frameworks.push(...projects.flatMap((project) => project.frameworks));
            managers.push(...projects.map((project) => project.manager));
            if (Object.keys(commands).length) {
                packages.push({
                    path: path.relative(root, target).replace(/\\/g, '/'),
                    languages: unique(projects.flatMap((project) => project.languages)),
                    packageManagers: unique(projects.map((project) => project.manager)),
                    commands
                });
            }
            if (depth < MAX_DEPTH) await visit(target, depth + 1, new Map([...parents, ...projects.map((project) => [project.kind, project])]));
        }));
    }

    await visit(root, 1, new Map(rootProjects.map((project) => [project.kind, project])));
    packages.sort((left, right) => left.path < right.path ? -1 : 1);
    return {languages: languages.sort(), frameworks: frameworks.sort(), managers: managers.sort(), packages};
}

// Los comandos se deducen de los manifiestos: nadie los ejecutó. `commandRuns` trae los que sí, con `detect --run`.
export async function detectRepository(targetDir = process.cwd()) {
    const root = path.resolve(targetDir);
    const rootEntries = await readdir(root).catch(() => []);
    const entrySet = new Set(rootEntries);

    const projects = await detectProjects(root, entrySet);
    const nested = await findPackages(root, projects);
    const commands = mergeCommands(projects);
    const {packages} = nested;
    const languages = unique([...projects.flatMap((project) => project.languages), ...nested.languages]);
    const frameworks = unique([...projects.flatMap((project) => project.frameworks), ...nested.frameworks]);
    const packageManagers = unique([...projects.map((project) => project.manager), ...nested.managers]);

    const hasDocker = entrySet.has('Dockerfile') || entrySet.has('docker-compose.yml') || entrySet.has('compose.yml');
    const isGitRepo = await fileExists(path.join(root, '.git'));
    const hasGitHubActions = await isDir(path.join(root, '.github', 'workflows'));
    const hasGitLabCi = entrySet.has('.gitlab-ci.yml');

    const agentFiles = [];
    for (const candidate of [
        'AGENTS.md',
        'CLAUDE.md',
        'GEMINI.md',
        '.github/copilot-instructions.md',
        '.cursorrules',
        '.cursor/rules',
        '.windsurfrules',
        'skills',
        'llms.txt'
    ]) {
        if (await fileExists(path.join(root, candidate))) {
            agentFiles.push(candidate);
        }
    }

    const kronforgeLock = await readJsonSafe(path.join(root, '.kronforge', 'lock.json'));
    const commandOf = (run) => (run.path === '.' ? commands : packages.find((item) => item.path === run.path)?.commands)?.[run.name];
    const commandRuns = (kronforgeLock?.commandRuns || []).filter((run) => commandOf(run) === run.command);
    const kronforgePreview = await fileExists(path.join(root, '.kronforge-preview', 'current.json'));

    const signals = {
        readme: entrySet.has('README.md'),
        license: entrySet.has('LICENSE') || entrySet.has('LICENSE.md'),
        securityPolicy: entrySet.has('SECURITY.md'),
        contributing: entrySet.has('CONTRIBUTING.md'),
        changelog: entrySet.has('CHANGELOG.md') || await fileExists(path.join(root, 'docs', 'CHANGELOG.md')),
        testsDir: entrySet.has('tests') || entrySet.has('test') || entrySet.has('__tests__') || Boolean(commands.test) || packages.some((item) => item.commands.test),
        ci: hasGitHubActions || hasGitLabCi,
        docker: hasDocker
    };

    let recommendedProfile = 'startup';
    if (signals.securityPolicy && signals.contributing && signals.ci) {
        recommendedProfile = 'enterprise';
    } else if (signals.license && (signals.contributing || signals.ci)) {
        recommendedProfile = 'opensource';
    }

    const recommendedPacks = ['agents-first', 'testing'];
    if (signals.ci || isGitRepo) recommendedPacks.push('gitflow');
    if (signals.docker || signals.securityPolicy || languages.length > 0) recommendedPacks.push('security');
    if (recommendedProfile === 'enterprise') {
        recommendedPacks.push('architecture', 'spec-driven', 'data-privacy');
    }

    return {
        root,
        name: projects.find((project) => project.name)?.name || path.basename(root),
        isGitRepo,
        languages,
        frameworks,
        packageManagers,
        commands,
        packages,
        commandRuns,
        ci: {
            githubActions: hasGitHubActions,
            gitlabCi: hasGitLabCi
        },
        agentFiles,
        kronforge: {
            installed: Boolean(kronforgeLock),
            profile: kronforgeLock?.profile || null,
            packs: (kronforgeLock?.packs || []).map((pack) => pack.id),
            previewStore: kronforgePreview
        },
        signals,
        recommendations: {
            profile: recommendedProfile,
            packs: [...new Set(recommendedPacks)]
        }
    };
}
