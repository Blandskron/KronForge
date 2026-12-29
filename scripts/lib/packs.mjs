import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const KRONFORGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Claude Code busca en .claude/skills; Codex, Gemini CLI, Copilot y OpenCode, en .agents/skills.
export const SKILL_FOLDERS = ['.agents/skills', '.claude/skills'];

export const PROJECT_PROFILES = {
    startup: {
        id: 'startup',
        title: 'Startup / Lean',
        summary: 'Adopción rápida con base agents-first y disciplina esencial de pruebas.',
        packs: ['agents-first', 'testing'],
        defaultAdapters: ['claude']
    },
    opensource: {
        id: 'opensource',
        title: 'Open Source',
        summary: 'Gobernanza abierta, pruebas, seguridad y ciclo de releases reproducible.',
        packs: ['agents-first', 'testing', 'security', 'gitflow'],
        defaultAdapters: ['claude', 'copilot']
    },
    enterprise: {
        id: 'enterprise',
        title: 'Enterprise / Regulated',
        summary: 'Cobertura integral: arquitectura, especificaciones, seguridad, privacidad y protocolos de evidencia.',
        packs: ['agents-first', 'testing', 'security', 'gitflow', 'architecture', 'spec-driven', 'data-privacy'],
        defaultAdapters: ['claude', 'gemini', 'copilot', 'cursor']
    }
};

export const ENGINEERING_PACKS = {
    'agents-first': {
        id: 'agents-first',
        title: 'Agents-First Foundation',
        summary: 'Prompt maestro, playbook agents-first y reglas base para preparar el repositorio.',
        entries: [
            {
                sourceType: 'prompt',
                sourcePath: 'prompts/agents-first-documentation-review.prompt.md',
                useCase: 'Crear o revisar la documentación del repositorio para agentes',
                target: '.kronforge/packs/agents-first/agents-first-documentation-review.prompt.md'
            },
            {
                sourceType: 'asset',
                assetId: 'ai-agent-engineering.prepare-agents-first',
                target: '.kronforge/packs/agents-first/prepare-agents-first.playbook.md'
            },
            {
                sourceType: 'asset',
                assetId: 'documentation-knowledge.invented-commands',
                target: '.kronforge/packs/agents-first/invented-commands.anti-pattern.md'
            },
            {
                sourceType: 'asset',
                assetId: 'ai-agent-engineering.agent-roles-and-handoffs',
                target: '.kronforge/packs/agents-first/agent-roles-and-handoffs.pattern.md'
            },
            {
                sourceType: 'asset',
                assetId: 'context-engineering.project-memory',
                target: '.kronforge/packs/agents-first/project-memory.template.md'
            }
        ]
    },
    testing: {
        id: 'testing',
        title: 'Testing & Quality Gates',
        summary: 'Prompts y checklists de pruebas unitarias, integración, pre-merge y Definition of Done.',
        entries: [
            {
                sourceType: 'asset',
                assetId: 'quality-engineering.unit-tests',
                target: '.kronforge/packs/testing/unit-tests.prompt.md'
            },
            {
                sourceType: 'asset',
                assetId: 'quality-engineering.integration-tests',
                target: '.kronforge/packs/testing/integration-tests.prompt.md'
            },
            {
                sourceType: 'asset',
                assetId: 'quality-engineering.pre-merge',
                target: '.kronforge/packs/testing/pre-merge.checklist.md'
            },
            {
                sourceType: 'asset',
                assetId: 'quality-engineering.definition-of-done-review',
                target: '.kronforge/packs/testing/definition-of-done-review.prompt.md'
            },
            {sourceType: 'skill', name: 'test-driven-development'},
            {sourceType: 'skill', name: 'structured-code-review'},
            {sourceType: 'skill', name: 'systematic-debugging'},
            {sourceType: 'skill', name: 'safe-refactoring'}
        ]
    },
    security: {
        id: 'security',
        title: 'Security & Agent Supply Chain',
        summary: 'Auditoría de seguridad, vulnerabilidades de dependencias y OWASP Agentic Skills Top 10.',
        entries: [
            {
                sourceType: 'asset',
                assetId: 'security.security-audit',
                target: '.kronforge/packs/security/security-audit.prompt.md'
            },
            {
                sourceType: 'asset',
                assetId: 'security.dependency-vulnerability-audit',
                target: '.kronforge/packs/security/dependency-vulnerability-audit.prompt.md'
            },
            {
                sourceType: 'asset',
                assetId: 'agent-supply-chain.owasp-agentic-skills-top-10',
                target: '.kronforge/packs/security/owasp-agentic-skills-top-10.checklist.md'
            },
            {
                sourceType: 'asset',
                assetId: 'agent-supply-chain.least-privilege-skill-tools',
                target: '.kronforge/packs/security/least-privilege-skill-tools.pattern.md'
            }
        ]
    },
    gitflow: {
        id: 'gitflow',
        title: 'Git Flow & Release Readiness',
        summary: 'Protocolos de estado del repositorio, preparación de publicación y revisión de releases.',
        entries: [
            {
                sourceType: 'asset',
                assetId: 'engineering-protocols.repository-state',
                target: '.kronforge/packs/gitflow/repository-state.protocol.md'
            },
            {
                sourceType: 'asset',
                assetId: 'engineering-protocols.release-readiness',
                target: '.kronforge/packs/gitflow/release-readiness.protocol.md'
            },
            {
                sourceType: 'asset',
                assetId: 'delivery-platform.release-readiness-review',
                target: '.kronforge/packs/gitflow/release-readiness-review.prompt.md'
            }
        ]
    },
    architecture: {
        id: 'architecture',
        title: 'Architecture & Decision Records',
        summary: 'Plantillas ADR/RFC, validación arquitectónica y diseño de repositorios AI-First.',
        entries: [
            {
                sourceType: 'asset',
                assetId: 'architecture.adr',
                target: '.kronforge/packs/architecture/adr.template.md'
            },
            {
                sourceType: 'asset',
                assetId: 'architecture.rfc',
                target: '.kronforge/packs/architecture/rfc.template.md'
            },
            {
                sourceType: 'asset',
                assetId: 'architecture.architecture-validation',
                target: '.kronforge/packs/architecture/architecture-validation.prompt.md'
            },
            {
                sourceType: 'asset',
                assetId: 'repository-engineering.design-ai-first-repository',
                target: '.kronforge/packs/architecture/design-ai-first-repository.playbook.md'
            }
        ]
    },
    'spec-driven': {
        id: 'spec-driven',
        title: 'Spec-Driven & Evidence Contracts',
        summary: 'Propuestas de cambio, delegación, evidencia verificable y protocolo de detención.',
        entries: [
            {
                sourceType: 'asset',
                assetId: 'product-technical-management.change-brief',
                target: '.kronforge/packs/spec-driven/change-brief.template.md'
            },
            {
                sourceType: 'asset',
                assetId: 'architecture.project-constitution',
                target: '.kronforge/packs/spec-driven/project-constitution.template.md'
            },
            {
                sourceType: 'asset',
                assetId: 'product-technical-management.feature-spec',
                target: '.kronforge/packs/spec-driven/feature-spec.template.md'
            },
            {
                sourceType: 'asset',
                assetId: 'software-development.brownfield-delta-change',
                target: '.kronforge/packs/spec-driven/brownfield-delta-change.playbook.md'
            },
            {
                sourceType: 'asset',
                assetId: 'engineering-protocols.evidence-record',
                target: '.kronforge/packs/spec-driven/evidence-record.template.md'
            },
            {
                sourceType: 'asset',
                assetId: 'engineering-protocols.work-delegation',
                target: '.kronforge/packs/spec-driven/work-delegation.protocol.md'
            },
            {
                sourceType: 'asset',
                assetId: 'engineering-protocols.completion-and-stop',
                target: '.kronforge/packs/spec-driven/completion-and-stop.protocol.md'
            }
        ]
    },
    'data-privacy': {
        id: 'data-privacy',
        title: 'Data Privacy & MCP Security',
        summary: 'Auditoría de privacidad, migraciones seguras, fronteras de confianza y seguridad MCP.',
        entries: [
            {
                sourceType: 'asset',
                assetId: 'security.privacy-audit',
                target: '.kronforge/packs/data-privacy/privacy-audit.prompt.md'
            },
            {
                sourceType: 'asset',
                assetId: 'security.compliance-and-privacy-controls',
                target: '.kronforge/packs/data-privacy/compliance-and-privacy-controls.checklist.md'
            },
            {
                sourceType: 'asset',
                assetId: 'mcp-integration.mcp-security',
                target: '.kronforge/packs/data-privacy/mcp-security.checklist.md'
            },
            {
                sourceType: 'asset',
                assetId: 'data.migration-rehearsal',
                target: '.kronforge/packs/data-privacy/migration-rehearsal.checklist.md'
            },
            {
                sourceType: 'asset',
                assetId: 'agent-supply-chain.skill-trust-boundaries',
                target: '.kronforge/packs/data-privacy/skill-trust-boundaries.architecture-note.md'
            }
        ]
    }
};

export function listAvailablePacks() {
    return Object.values(ENGINEERING_PACKS).map(({id, title, summary, entries}) => ({
        id,
        title,
        summary,
        fileCount: entries.length
    }));
}

export function listAvailableProfiles() {
    return Object.values(PROJECT_PROFILES);
}

// Un enlace a otra parte de KronForge no existe en el repositorio de destino: se cambia por la misma versión en GitHub.
function publishLinks(text, source, version, ownFolder = null) {
    let fenced = false;
    return text.split('\n').map((line) => {
        if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
        if (fenced) return line;
        return line.replace(/(\]\()([^)\s]+)(\))/g, (match, open, target, close) => {
            if (/^(?:[a-z][a-z+.-]*:|#|\/)/i.test(target)) return match;
            const [pathname, fragment] = target.split('#', 2);
            const absolute = path.posix.join(path.posix.dirname(source), pathname);
            if (ownFolder && absolute.startsWith(`${ownFolder}/`)) return match;
            return `${open}https://github.com/Blandskron/KronForge/blob/v${version}/${absolute}${fragment ? `#${fragment}` : ''}${close}`;
        });
    }).join('\n');
}

// Siempre LF, para que la huella no dependa de cómo Git dejó esta copia.
async function readPublished(source, version, ownFolder) {
    const bytes = await readFile(path.join(KRONFORGE_ROOT, source));
    if (!source.endsWith('.md')) return bytes;
    const text = bytes.toString('utf8').replace(/\r\n/g, '\n');
    return Buffer.from(publishLinks(text, source, version, ownFolder), 'utf8');
}

async function readSkill(name, version) {
    const folder = `skills/${name}`;
    const entries = await readdir(path.join(KRONFORGE_ROOT, folder), {recursive: true, withFileTypes: true});
    return Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
        const source = path.relative(KRONFORGE_ROOT, path.join(entry.parentPath, entry.name)).replace(/\\/g, '/');
        let bytes = await readPublished(source, version, folder);
        // La sección de procedencia habla de regenerar el archivo dentro de KronForge; el origen ya está en metadata.
        if (source === `${folder}/SKILL.md`) bytes = Buffer.from(`${bytes.toString('utf8').split('\n## Procedencia\n')[0].trimEnd()}\n`, 'utf8');
        return {source, relative: source.slice(folder.length + 1), bytes};
    }));
}

export async function resolvePackFiles(packIds, {skillFolders = SKILL_FOLDERS} = {}) {
    const catalog = JSON.parse(await readFile(path.join(KRONFORGE_ROOT, 'library', 'catalog.json'), 'utf8'));
    const assetsById = new Map((catalog.assets || []).map((asset) => [asset.id, asset]));
    const resolvedPacks = [];
    const files = new Map();
    const skills = [];
    const guides = [];

    for (const packId of packIds) {
        const pack = ENGINEERING_PACKS[packId];
        if (!pack) {
            throw new Error(`Pack desconocido: ${packId}. Disponibles: ${Object.keys(ENGINEERING_PACKS).join(', ')}`);
        }
        resolvedPacks.push({id: pack.id, title: pack.title, version: catalog.frameworkVersion});
        for (const entry of pack.entries) {
            if (entry.sourceType === 'skill') {
                skills.push(entry.name);
                for (const {source, relative, bytes} of await readSkill(entry.name, catalog.frameworkVersion)) {
                    for (const folder of skillFolders) {
                        const skillFolder = `${folder}/${entry.name}`;
                        const target = `${skillFolder}/${relative}`;
                        files.set(target, {target, packId: pack.id, sourceRef: source, bytes, skillFolder});
                    }
                }
                continue;
            }
            let sourceRef;
            let useCase;
            if (entry.sourceType === 'prompt') {
                sourceRef = entry.sourcePath;
                useCase = entry.useCase;
            } else {
                const asset = assetsById.get(entry.assetId);
                if (!asset) {
                    throw new Error(`Activo no encontrado en catálogo para pack ${packId}: ${entry.assetId}`);
                }
                sourceRef = `library/${asset.path}`;
                useCase = asset.useCases[0];
            }
            guides.push({file: entry.target.replace('.kronforge/packs/', ''), useCase});
            const bytes = await readPublished(sourceRef, catalog.frameworkVersion);
            files.set(entry.target, {
                target: entry.target,
                packId: pack.id,
                sourceRef,
                bytes
            });
        }
    }

    return {
        frameworkVersion: catalog.frameworkVersion,
        packs: resolvedPacks,
        skills,
        guides,
        files: [...files.values()].sort((a, b) => a.target.localeCompare(b.target))
    };
}
