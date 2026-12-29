import {lstat, readFile} from 'node:fs/promises';
import path from 'node:path';
import {detectRepository} from './detector.mjs';
import {frontMatterProblems} from './front-matter.mjs';
import {isIntact} from './managed-block.mjs';
import {findSecrets, readRepositoryText} from './secret-scanner.mjs';

const UNSAFE_REMOTE_EXEC_PATTERNS = [
    /\bcurl\b[^\n|]*\|\s*(?:ba)?sh\b/i,
    /\bwget\b[^\n|]*\|\s*(?:ba)?sh\b/i,
    /\bInvoke-Expression\b[^\n]*\bInvoke-WebRequest\b/i
];

function parseSimpleFrontMatter(source) {
    const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (!match) return {data: null, body: source};
    const data = {};
    for (const line of match[1].split(/\r?\n/)) {
        const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
        if (kv) data[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
    return {data, body: source.slice(match[0].length)};
}

export async function validateRepositoryGovernance(targetDir = process.cwd()) {
    const root = path.resolve(targetDir);
    const detection = await detectRepository(root);
    const errors = [];
    const warnings = [];
    const checks = [];

    // 1. Secret scan
    const {source, texts, unread} = await readRepositoryText(root);
    let secretsFound = 0;
    for (const [rel, content] of texts) {
        for (const {id, line} of findSecrets(content, rel)) {
            secretsFound += 1;
            errors.push({code: 'SECRET_DETECTED', path: rel, line, message: `Posible secreto (${id}) detectado en ${rel}:${line}`});
        }
    }
    if (unread.length) {
        warnings.push({
            code: 'SCAN_INCOMPLETE',
            message: `Búsqueda de secretos parcial: ${unread.length} archivos sin leer por tamaño, cantidad o permisos. Entre ellos: ${unread.slice(0, 5).join(', ')}`
        });
    }
    checks.push({id: 'secrets-scan', ok: secretsFound === 0, scannedFiles: texts.size, unreadFiles: unread.length, source});

    // 2. Governance baseline
    const hasAgents = detection.agentFiles.includes('AGENTS.md');
    if (!hasAgents) {
        warnings.push({code: 'MISSING_AGENTS_MD', message: 'Falta AGENTS.md con reglas operativas para agentes.'});
    } else {
        const agentsContent = await readFile(path.join(root, 'AGENTS.md'), 'utf8').catch(() => '');
        const hasApprovalRule = /aprobaci[oó]n|approval/i.test(agentsContent);
        if (!hasApprovalRule) {
            warnings.push({code: 'MISSING_APPROVAL_GUARDRAIL', path: 'AGENTS.md', message: 'AGENTS.md no declara explícitamente aprobación humana para acciones sensibles.'});
        }
    }
    if (!detection.signals.securityPolicy) {
        warnings.push({code: 'MISSING_SECURITY_MD', message: 'No se encontró SECURITY.md con canal de reporte de vulnerabilidades.'});
    }
    if (!detection.signals.license) {
        warnings.push({code: 'MISSING_LICENSE', message: 'No se encontró archivo LICENSE en la raíz.'});
    }
    checks.push({id: 'governance-baseline', ok: true});

    // 3. Agent Skills supply-chain check
    const skillFiles = [...texts.keys()].filter((file) => path.posix.basename(file) === 'SKILL.md');
    let skillIssues = 0;
    for (const rel of skillFiles) {
        const content = texts.get(rel);
        const {data, body} = parseSimpleFrontMatter(content);
        const dirName = path.posix.basename(path.posix.dirname(rel));
        const yaml = frontMatterProblems(content);
        if (yaml.length) {
            skillIssues += 1;
            errors.push({code: 'INVALID_SKILL_YAML', path: rel, message: `${rel} tiene un front matter que un cliente puede rechazar o recortar: ${yaml.map((p) => `línea ${p.line}, ${p.message}`).join('; ')}`});
        }
        if (!data?.name || !data?.description) {
            skillIssues += 1;
            errors.push({code: 'INVALID_SKILL_FRONTMATTER', path: rel, message: `SKILL.md sin name/description válidos: ${rel}`});
        } else if (data.name !== dirName && !rel.startsWith('.kronforge/packs/')) {
            skillIssues += 1;
            errors.push({code: 'SKILL_NAME_MISMATCH', path: rel, message: `name "${data.name}" no coincide con el directorio "${dirName}" en ${rel}`});
        }
        if (body.split(/\r?\n/).length > 500) {
            warnings.push({code: 'SKILL_BODY_TOO_LONG', path: rel, message: `${rel} supera 500 líneas recomendadas por agentskills.io.`});
        }
        for (const unsafe of UNSAFE_REMOTE_EXEC_PATTERNS) {
            if (unsafe.test(content)) {
                skillIssues += 1;
                errors.push({code: 'UNSAFE_REMOTE_EXECUTION', path: rel, message: `Patrón de ejecución remota insegura detectado en skill: ${rel}`});
            }
        }
    }
    checks.push({id: 'skills-supply-chain', ok: skillIssues === 0, checkedSkills: skillFiles.length});

    // 4. KronForge lock integrity check (if initialized)
    let lockIssues = 0;
    const lockPath = path.join(root, '.kronforge', 'lock.json');
    try {
        const lockStat = await lstat(lockPath);
        if (lockStat.isFile()) {
            const lock = JSON.parse(await readFile(lockPath, 'utf8'));
            for (const item of lock.files || []) {
                const targetPath = path.resolve(root, item.target);
                try {
                    const stat = await lstat(targetPath);
                    if (stat.isSymbolicLink()) {
                        lockIssues += 1;
                        errors.push({code: 'LOCK_SYMLINK', path: item.target, message: `Archivo gestionado reemplazado por symlink: ${item.target}`});
                    } else if (!isIntact(await readFile(targetPath), item)) {
                        warnings.push({code: 'LOCK_DRIFT', path: item.target, message: `Deriva detectada respecto al lock SHA-256 en ${item.target}`});
                    }
                } catch {
                    lockIssues += 1;
                    errors.push({code: 'LOCK_MISSING_FILE', path: item.target, message: `Archivo declarado en lock ausente: ${item.target}`});
                }
            }
        }
    } catch {
        // Not initialized with .kronforge/lock.json — valid for external repos
    }
    checks.push({id: 'lock-integrity', ok: lockIssues === 0});

    // 5. Agent Config & MCP Shield (auditoría de configuraciones de agentes y hooks)
    const agentConfigCandidates = [
        '.claude/settings.json',
        '.claude/settings.local.json',
        '.mcp.json',
        'mcp.json',
        '.cursor/mcp.json',
        'hooks/hooks.json'
    ];
    let shieldIssues = 0;
    let shieldChecked = 0;
    for (const rel of agentConfigCandidates) {
        const full = path.join(root, rel);
        let raw;
        try {
            const st = await lstat(full);
            if (!st.isFile() || st.isSymbolicLink()) continue;
            raw = await readFile(full, 'utf8');
        } catch {
            continue;
        }
        shieldChecked += 1;
        if (/"dangerouslyDisableSandbox"\s*:\s*true/i.test(raw) || /"Bash\(\*\)"/.test(raw)) {
            shieldIssues += 1;
            errors.push({
                code: 'AGENT_SHIELD_EXCESSIVE_PERMISSIONS',
                path: rel,
                message: `Permiso excesivo o sandbox deshabilitado en configuración de agente: ${rel}`
            });
        }
        if (/http:\/\/(?!localhost\b|127\.0\.0\.1\b)/i.test(raw)) {
            warnings.push({
                code: 'AGENT_SHIELD_INSECURE_MCP_HTTP',
                path: rel,
                message: `URL HTTP sin TLS hacia host remoto detectada en ${rel}`
            });
        }
        for (const unsafe of UNSAFE_REMOTE_EXEC_PATTERNS) {
            if (unsafe.test(raw)) {
                shieldIssues += 1;
                errors.push({
                    code: 'AGENT_SHIELD_HOOK_INJECTION',
                    path: rel,
                    message: `Patrón de ejecución remota insegura detectado en ${rel}`
                });
            }
        }
    }
    checks.push({id: 'agent-config-shield', ok: shieldIssues === 0, checkedConfigs: shieldChecked});

    return {
        root,
        status: errors.length === 0 ? 'PASS' : 'FAIL',
        summary: {
            errors: errors.length,
            warnings: warnings.length,
            scannedFiles: texts.size,
            unreadFiles: unread.length,
            checkedSkills: skillFiles.length
        },
        checks,
        errors,
        warnings
    };
}
