import {createHash} from 'node:crypto';
import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {discoverContext} from './context-discovery.mjs';
import {detectRepository} from './detector.mjs';
import {frontMatterProblems, frontMatterText} from './front-matter.mjs';
import {currentCommit} from './git-state.mjs';
import {validateRepositoryGovernance} from './governance-validator.mjs';
import {readLock} from './installer.mjs';
import {findBlock, toText} from './managed-block.mjs';
import {KRONFORGE_ROOT} from './packs.mjs';

function sha256(text) {
    return createHash('sha256').update(text, 'utf8').digest('hex');
}

function gradeFromScore(total, blocked) {
    if (blocked) return 'F';
    if (total >= 90) return 'A';
    if (total >= 75) return 'B';
    if (total >= 60) return 'C';
    if (total >= 40) return 'D';
    return 'E';
}

const SKILL_DIRS = ['skills', '.agents/skills', '.claude/skills'];

// Revisa forma y contenido mínimo. No dice si el skill ayuda al agente: eso solo se sabe midiéndolo.
export async function evaluateSkills(targetDir = process.cwd()) {
    const root = path.resolve(targetDir);
    const installed = new Set((await readLock(root).catch(() => null))?.files?.map((file) => file.target));
    const results = [];

    for (const folder of SKILL_DIRS) {
        for (const entry of await readdir(path.join(root, folder), {withFileTypes: true}).catch(() => [])) {
            const relative = `${folder}/${entry.name}/SKILL.md`;
            const content = entry.isDirectory() && await readFile(path.join(root, relative), 'utf8').catch(() => null);
            if (typeof content !== 'string') continue;

            const body = content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
            const lines = body.split(/\r?\n/).length;
            const checks = {
                hasName: frontMatterText(content, 'name') === entry.name,
                // Es lo único que ve el cliente para decidir si carga el skill.
                hasDescription: frontMatterText(content, 'description').length >= 40,
                hasInstructions: (body.replace(/^#.*$/gm, '').match(/[\p{L}\p{N}]+/gu) || []).length >= 40,
                hasSteps: (body.match(/^\s*(?:[-*]|\d+[.)])\s+\S/gm) || []).length >= 2 || /^\s*(?:```|\|.*\|)/m.test(body),
                validYaml: frontMatterProblems(content).length === 0,
                underLineLimit: lines <= 500,
                noUnsafeRemote: !/\b(?:curl|wget)\b[^\n|]*\|\s*(?:ba)?sh\b/i.test(content)
            };
            const {hasName, hasDescription, hasInstructions, hasSteps, ...safety} = checks;
            const quality = [hasName, hasDescription, hasInstructions, hasSteps];
            results.push({
                skill: entry.name,
                path: relative,
                managed: installed.has(relative),
                lines,
                score: Object.values(safety).every(Boolean) ? 25 * quality.filter(Boolean).length : 0,
                verdict: hasName && hasDescription && hasInstructions && Object.values(safety).every(Boolean) ? 'PASS' : 'FAIL',
                checks
            });
        }
    }

    return {
        root,
        total: results.length,
        passed: results.filter((r) => r.verdict === 'PASS').length,
        results
    };
}

// Lo que escribió el equipo en el primero de esos archivos que exista, sin el bloque de KronForge, títulos ni comentarios.
async function ownText(root, ...files) {
    for (const file of files) {
        const bytes = await readFile(path.join(root, file)).catch(() => null);
        if (!bytes) continue;
        const found = findBlock(toText(bytes));
        const text = found && !found.broken ? Buffer.from(found.outside, 'latin1') : bytes;
        return text.toString('utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/^#.*$/gm, '').trim();
    }
    return '';
}

async function hasFileWith(root, folder, matches) {
    const files = await readdir(path.join(root, folder), {withFileTypes: true, recursive: true}).catch(() => []);
    for (const file of files) {
        if (!file.isFile() || file.name.startsWith('.')) continue;
        if (await matches(file.name, path.relative(root, path.join(file.parentPath, file.name)))) return true;
    }
    return false;
}

// Mide lo que hay en el repositorio, no lo que instala KronForge: instalarlo no cambia el puntaje.
export async function scoreRepository(targetDir = process.cwd()) {
    const root = path.resolve(targetDir);
    const [detection, context, governance, skillsEval] = await Promise.all([
        detectRepository(root),
        discoverContext(root),
        validateRepositoryGovernance(root),
        evaluateSkills(root)
    ]);

    const written = async (min, ...files) => (await ownText(root, ...files)).length >= min;
    const agents = await ownText(root, 'AGENTS.md');
    const hasAgents = agents.length >= 80;
    const adapters = await Promise.all(['CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.cursorrules', '.windsurfrules'].map((file) => written(1, file)));
    const allCommands = [detection.commands, ...detection.packages.map((item) => item.commands)];
    const hasTests = allCommands.some((commands) => commands.test)
        || (await Promise.all(['tests', 'test', '__tests__'].map((folder) => hasFileWith(root, folder, (_, file) => written(1, file))))).some(Boolean);
    const hasCi = await written(1, '.gitlab-ci.yml')
        || await hasFileWith(root, '.github/workflows', async (name, file) => /\.ya?ml$/.test(name) && /^jobs:/m.test(await ownText(root, file)));

    const dimensions = [
        {
            id: 'agent-readiness',
            name: 'Preparación para agentes',
            criteria: [
                {label: 'AGENTS.md con contenido propio', passed: hasAgents, weight: 7},
                {label: 'Regla de aprobación humana en AGENTS.md', passed: hasAgents && /aprobaci[oó]n|approval/i.test(agents), weight: 5},
                {label: 'Adaptador o skill propios', passed: adapters.some(Boolean) || skillsEval.results.some((skill) => !skill.managed && skill.verdict === 'PASS'), weight: 4},
                {label: 'AGENTS.md de menos de 300 líneas', passed: hasAgents && !context.warnings.some((w) => w.code === 'OVERSIZED_AGENTS_MD'), weight: 4}
            ]
        },
        {
            id: 'documentation-specs',
            name: 'Documentación y especificación',
            criteria: [
                {label: 'README.md con contenido', passed: await written(80, 'README.md'), weight: 6},
                {label: 'CHANGELOG con contenido', passed: await written(20, 'CHANGELOG.md', 'docs/CHANGELOG.md'), weight: 5},
                {label: 'CONTRIBUTING.md con contenido', passed: await written(80, 'CONTRIBUTING.md', '.github/CONTRIBUTING.md', 'docs/CONTRIBUTING.md'), weight: 4},
                {label: 'Documentación propia en docs/', passed: await hasFileWith(root, 'docs', (name, file) => /\.md$/i.test(name) && !/^CHANGELOG/i.test(name) && written(80, file)), weight: 5}
            ]
        },
        {
            id: 'quality-testing',
            name: 'Calidad y pruebas',
            criteria: [
                {label: 'Pruebas o comando de pruebas', passed: hasTests, weight: 8},
                {label: 'CI con trabajos definidos (GitHub Actions o GitLab CI)', passed: hasCi, weight: 6},
                {label: 'Convenciones técnicas detectadas', passed: context.entries.some((e) => e.kind === 'convention' && e.bytes > 0) || detection.packageManagers.length > 0, weight: 6}
            ]
        },
        {
            id: 'security-governance',
            name: 'Seguridad y gobernanza',
            criteria: [
                {label: 'Sin secretos detectados', passed: !governance.errors.some((e) => e.code === 'SECRET_DETECTED'), weight: 8},
                {label: 'SECURITY.md con contenido', passed: await written(40, 'SECURITY.md', '.github/SECURITY.md', 'docs/SECURITY.md'), weight: 4},
                {label: 'LICENSE con contenido', passed: await written(40, 'LICENSE', 'LICENSE.md', 'LICENSE.txt'), weight: 4},
                {label: 'Skills y lock sin errores de supply chain', passed: governance.checks.every((c) => c.ok), weight: 4}
            ]
        },
        {
            id: 'operations-traceability',
            name: 'Operación y trazabilidad',
            criteria: [
                {label: 'Repositorio Git', passed: detection.isGitRepo, weight: 6},
                {label: 'Comando de lint, tipos, build o validación', passed: allCommands.some((c) => c.lint || c.typecheck || c.build || c.validate || c.quality), weight: 7},
                {label: 'Sin deriva crítica de lock', passed: !governance.errors.some((e) => e.code.startsWith('LOCK_')), weight: 7}
            ]
        }
    ];

    const scoredDimensions = dimensions.map((dim) => {
        const score = dim.criteria.reduce((sum, item) => sum + (item.passed ? item.weight : 0), 0);
        const max = dim.criteria.reduce((sum, item) => sum + item.weight, 0);
        return {...dim, score, max};
    });

    const total = scoredDimensions.reduce((sum, dim) => sum + dim.score, 0);
    const blocked = governance.status === 'FAIL';
    const grade = gradeFromScore(total, blocked);
    const verdict = blocked ? 'FAIL' : total >= 60 ? 'PASS' : 'NEEDS_REVIEW';

    return {
        schemaVersion: 2,
        generatedAt: new Date().toISOString(),
        root,
        repository: detection.name,
        total,
        max: 100,
        grade,
        verdict,
        governanceStatus: governance.status,
        dimensions: scoredDimensions,
        skillsEvaluation: skillsEval
    };
}

export async function auditRepository(targetDir = process.cwd()) {
    const root = path.resolve(targetDir);
    const [detection, context, governance, score] = await Promise.all([
        detectRepository(root),
        discoverContext(root),
        validateRepositoryGovernance(root),
        scoreRepository(root)
    ]);

    const findings = [];
    for (const err of governance.errors) {
        findings.push({severity: 'high', code: err.code, message: err.message, path: err.path || null});
    }
    for (const warn of governance.warnings) {
        findings.push({severity: 'medium', code: warn.code, message: warn.message, path: warn.path || null});
    }
    for (const warn of context.warnings) {
        findings.push({severity: 'low', code: warn.code, message: warn.message, path: warn.path || null});
    }

    const nextActions = [];
    if (!detection.kronforge.installed) {
        nextActions.push(`npx kronforge init --profile ${detection.recommendations.profile} --dry-run`);
    }
    if (!detection.signals.securityPolicy) {
        nextActions.push('npx kronforge install security --dry-run');
    }
    if (findings.some((f) => f.severity === 'high')) {
        nextActions.push('Resolver todos los hallazgos de severidad HIGH antes de publicar o integrar.');
    }

    // Sin fecha ni rutas locales: el mismo commit con los mismos hallazgos da siempre la misma huella.
    const evidence = {
        schemaVersion: 2,
        protocol: 'AFP-004',
        frameworkVersion: JSON.parse(await readFile(path.join(KRONFORGE_ROOT, 'package.json'), 'utf8')).version,
        repository: detection.name,
        commit: currentCommit(root),
        verdict: score.verdict,
        score: score.total,
        grade: score.grade,
        governanceStatus: governance.status,
        findings
    };

    return {
        ...evidence,
        findingsCount: findings.length,
        generatedAt: score.generatedAt,
        root,
        digestSha256: sha256(JSON.stringify(evidence)),
        detection,
        score,
        governance,
        contextSummary: context.summary,
        nextActions
    };
}

export function renderAssuranceMarkdown(audit) {
    const dimRows = audit.score.dimensions
        .map((d) => `| ${d.name} | ${d.score}/${d.max} |`)
        .join('\n');
    const findingLines = audit.findings.length
        ? audit.findings.map((f) => `- **[${f.severity.toUpperCase()}]** \`${f.code}\`: ${f.message}`).join('\n')
        : '- Sin hallazgos registrados.';
    const actionLines = audit.nextActions.length
        ? audit.nextActions.map((a) => `- \`${a}\``).join('\n')
        : '- Repositorio alineado; mantener `kronforge validate` en CI.';

    return `# KronForge Assurance Report — ${audit.repository}

- **Fecha:** ${audit.generatedAt}
- **Commit:** ${audit.commit ? `\`${audit.commit}\`` : 'sin Git'}
- **Protocolo de evidencia:** \`${audit.protocol}\`
- **Veredicto:** \`${audit.verdict}\`
- **Engineering Score:** **${audit.score.total}/100 · Nivel ${audit.grade}**
- **Gobernanza:** \`${audit.governanceStatus}\`
- **Huella del resultado (SHA-256):** \`${audit.digestSha256}\`

## Desglose por dimensión

| Dimensión | Puntaje |
|---|---|
${dimRows}

## Hallazgos (${audit.findings.length})

${findingLines}

## Próximas acciones recomendadas

${actionLines}
`;
}
