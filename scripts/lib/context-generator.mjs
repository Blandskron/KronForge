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

export function renderAgentsMarkdown(detection, profileId, {skills = [], guides = []} = {}) {
    const detectedLanguages = detection.languages.length ? detection.languages.join(', ') : 'No detectado automáticamente';
    const detectedManagers = detection.packageManagers.length ? detection.packageManagers.join(', ') : 'No detectado automáticamente';
    const commandLines = Object.entries(detection.commands || {});
    const commandsSection = commandLines.length
        ? commandLines.map(([name, cmd]) => `- **${name}:** \`${cmd}\``).join('\n')
        : '- Ningún comando verificado automáticamente todavía. Documenta solo comandos reales existentes en este repositorio.';

    const skillsLine = skills.length ? `Skills, en \`.agents/skills/\`: ${skills.map((name) => `\`${name}\``).join(', ')}.\n\n` : '';
    const index = guides.length
        ? `${skillsLine}Guías, en \`.kronforge/packs/\`. Abre solo la que corresponda a tu tarea:\n\n${guides.map(({file, useCase}) => `- ${useCase}: \`${file}\``).join('\n')}`
        : 'Sin packs instalados todavía.';

    return `# AGENTS.md — ${detection.name}

> Contexto agents-first generado por KronForge (perfil \`${profileId}\`). Mantén este archivo sincronizado con la evidencia real del repositorio.

## Stack detectado

- **Lenguajes:** ${detectedLanguages}
- **Gestores de paquetes:** ${detectedManagers}
- **Git:** ${detection.isGitRepo ? 'sí' : 'no detectado'}
- **CI:** ${detection.ci.githubActions ? 'GitHub Actions' : detection.ci.gitlabCi ? 'GitLab CI' : 'no detectado'}

## Comandos verificados

${commandsSection}

## Cuándo usar lo instalado

${index}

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
    const text = {
        claude: '@AGENTS.md\n',
        gemini: '@./AGENTS.md\n',
        copilot: 'Sigue las instrucciones de [`AGENTS.md`](../AGENTS.md).\n'
    }[adapterId];
    return {target: adapter.target, bytes: Buffer.from(text, 'utf8')};
}
