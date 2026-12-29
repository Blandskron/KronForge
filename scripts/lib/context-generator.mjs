const SUPPORTED_ADAPTERS = {
    claude: {
        id: 'claude',
        target: 'CLAUDE.md',
        title: 'Adaptador para Claude / Claude Code'
    },
    gemini: {
        id: 'gemini',
        target: 'GEMINI.md',
        title: 'Adaptador para Gemini CLI'
    },
    copilot: {
        id: 'copilot',
        target: '.github/copilot-instructions.md',
        title: 'Adaptador para GitHub Copilot'
    },
    cursor: {
        id: 'cursor',
        target: '.cursor/rules/kronforge.mdc',
        title: 'Adaptador para Cursor'
    },
    codex: {
        id: 'codex',
        // Codex lee el AGENTS.md de la raíz: no necesita un archivo propio.
        target: 'AGENTS.md',
        title: 'OpenAI Codex'
    }
};

export function listSupportedAdapters() {
    return Object.values(SUPPORTED_ADAPTERS);
}

function renderIndex({skills = [], guides = []}) {
    if (!guides.length) return 'Sin packs instalados todavía.';
    const skillsLine = skills.length ? `Skills, en \`.agents/skills/\`: ${skills.map((name) => `\`${name}\``).join(', ')}.\n\n` : '';
    return `${skillsLine}Guías, en \`.kronforge/packs/\`. Abre solo la que corresponda a tu tarea:\n\n${guides.map(({file, useCase}) => `- ${useCase}: \`${file}\``).join('\n')}`;
}

// Separa lo que solo se dedujo de los manifiestos de lo que alguien ejecutó.
function renderCommands({commands = {}, packages = [], commandRuns = []}) {
    const describe = (location, name, command) => {
        const run = commandRuns.find((item) => item.path === location && item.name === name);
        const where = run && `el ${run.at}${run.commit ? ` en \`${run.commit}\`` : ''}`;
        const status = !run ? '' : run.ok ? ` (ejecutado con éxito ${where})` : ` (falló ${where}, código ${run.exitCode})`;
        return `**${name}** \`${command}\`${status}`;
    };
    const lines = Object.entries(commands).map(([name, command]) => `- ${describe('.', name, command)}`);
    const groups = new Map();
    for (const item of packages) {
        const text = Object.entries(item.commands).map(([name, command]) => describe(item.path, name, command)).join(', ');
        groups.set(text, [...(groups.get(text) || []), `\`${item.path}/\``]);
    }
    for (const [text, folders] of groups) lines.push(`- Desde ${folders.join(', ')}: ${text}`);
    if (!lines.length) return 'No se detectó ningún comando. Documenta fuera de este bloque los que existan de verdad.';
    return `Detectados en los archivos del proyecto. Solo se ejecutaron los que indican un resultado; prueba los demás antes de confiar en ellos.\n\n${lines.join('\n')}`;
}

// Para un AGENTS.md que ya existía: solo el índice, sin repetir ni contradecir lo que escribió el equipo.
export function renderAgentsIndex(installed) {
    return `## Cuándo usar lo instalado por KronForge\n\n${renderIndex(installed)}\n`;
}

export function renderAgentsMarkdown(detection, profileId, installed = {}) {
    const detectedLanguages = detection.languages.length ? detection.languages.join(', ') : 'No detectado automáticamente';
    const detectedManagers = detection.packageManagers.length ? detection.packageManagers.join(', ') : 'No detectado automáticamente';
    return `# AGENTS.md — ${detection.name}

> Contexto generado por KronForge (perfil \`${profileId}\`). Escribe las reglas del equipo fuera de este bloque: si algo se contradice, vale lo de fuera.

## Stack detectado

- **Lenguajes:** ${detectedLanguages}
- **Gestores de paquetes:** ${detectedManagers}
- **Git:** ${detection.isGitRepo ? 'sí' : 'no detectado'}
- **CI:** ${detection.ci.githubActions ? 'GitHub Actions' : detection.ci.gitlabCi ? 'GitLab CI' : 'no detectado'}

## Comandos

${renderCommands(detection)}

## Cuándo usar lo instalado

${renderIndex(installed)}

## Reglas operativas

- Leer antes de modificar cualquier archivo.
- No inventar comandos, arquitectura, dependencias ni resultados de pruebas.
- Presentar plan antes de cambios relevantes o destructivos.
- Solicitar aprobación humana ante cambios irreversibles, credenciales o despliegues públicos.
- No exponer secretos ni relajar pruebas o controles de seguridad para aprobar validaciones.
- Entregar evidencia reproducible al cerrar cada tarea.
`;
}

// Devuelve null si el cliente lee AGENTS.md sin ayuda.
export function renderAdapterFile(adapterId, projectName) {
    const adapter = SUPPORTED_ADAPTERS[adapterId];
    if (!adapter) {
        throw new Error(`Adaptador no soportado: ${adapterId}. Disponibles: ${Object.keys(SUPPORTED_ADAPTERS).join(', ')}`);
    }

    if (adapter.target === 'AGENTS.md') return null;

    if (adapterId === 'cursor') {
        return {
            target: adapter.target,
            bytes: Buffer.from(`---
description: KronForge agents-first operational rules for ${projectName}
alwaysApply: true
---

Sigue \`AGENTS.md\`, en la raíz. Su índice dice qué guía abrir según la tarea: no hace falta leerlas todas.
`, 'utf8')
        };
    }

    // Claude Code y Gemini CLI importan el archivo; un enlace no lo carga.
    // Si el archivo del equipo ya cumple `linked`, no hace falta agregarle nada.
    const text = {
        claude: '@AGENTS.md\n',
        gemini: '@./AGENTS.md\n',
        copilot: 'Sigue las instrucciones de [`AGENTS.md`](../AGENTS.md).\n'
    }[adapterId];
    const linked = adapterId === 'copilot' ? /AGENTS\.md/ : /(?:^|\s)@(?:\.\/)?AGENTS\.md(?=\s|$)/;
    return {target: adapter.target, bytes: Buffer.from(text, 'utf8'), linked};
}
