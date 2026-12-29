import {createHash} from 'node:crypto';
import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {yamlScalar} from './front-matter.mjs';
import {currentCommit} from './git-state.mjs';
import {findSecrets} from './secret-scanner.mjs';

const MEMORY_DIR = '.kronforge/memory';
const CHECKPOINTS_DIR = '.kronforge/checkpoints';
const LEARNING_FILE = '.kronforge/learning/candidates.json';

function sha256(text) {
    return createHash('sha256').update(text, 'utf8').digest('hex');
}

function slugify(value) {
    return String(value || '')
        .toLocaleLowerCase('es')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'entry';
}

// Escribe sin pisar nada: si el nombre está ocupado, agrega un número.
async function writeNew(root, folder, name, extension, content) {
    for (let n = 1; ; n += 1) {
        const relative = `${folder}/${name}${n > 1 ? `-${n}` : ''}${extension}`;
        try {
            await writeFile(path.join(root, relative), content, {encoding: 'utf8', flag: 'wx'});
            return relative;
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }
    }
}

const noteFiles = async (memDir) => (await readdir(memDir).catch(() => [])).filter((file) => file.endsWith('.md') && file !== 'INDEX.md').sort();

// Agrega al índice las notas que falten. No reescribe lo que ya tiene.
async function updateIndex(root) {
    const memDir = path.join(root, MEMORY_DIR);
    const indexPath = path.join(memDir, 'INDEX.md');
    const index = await readFile(indexPath, 'utf8');
    const lines = [];
    for (const file of await noteFiles(memDir)) {
        if (index.includes(`](${file})`)) continue;
        const heading = (await readFile(path.join(memDir, file), 'utf8')).match(/^# (.+)$/m)?.[1] || file;
        lines.push(`- [${heading.trim().replace(/[[\]]/g, '')}](${file})`);
    }
    if (!lines.length) return;
    const separator = /^- .*\n$/m.test(index.slice(index.trimEnd().lastIndexOf('\n') + 1)) ? '' : '\n';
    await writeFile(indexPath, `${index.trimEnd()}\n${separator}${lines.join('\n')}\n`, 'utf8');
}

export async function initMemory(targetDir = process.cwd()) {
    const root = path.resolve(targetDir);
    const memDir = path.join(root, MEMORY_DIR);
    const cpDir = path.join(root, CHECKPOINTS_DIR);
    await mkdir(memDir, {recursive: true});
    await mkdir(cpDir, {recursive: true});

    const indexPath = path.join(memDir, 'INDEX.md');
    let createdIndex = false;
    try {
        await readFile(indexPath, 'utf8');
    } catch {
        const content = `# KronForge Project Memory Index

> Memoria operativa persistente entre sesiones (Markdown canónico). No duplica \`AGENTS.md\` ni ADRs; registra solo hechos verificados, checkpoints y pendientes.
`;
        await writeFile(indexPath, content, 'utf8');
        createdIndex = true;
    }

    return {
        root,
        memoryDir: MEMORY_DIR,
        checkpointsDir: CHECKPOINTS_DIR,
        createdIndex
    };
}

export async function saveMemoryEntry(targetDir = process.cwd(), options = {}) {
    const root = path.resolve(targetDir);
    const title = String(options.title || '').replace(/\s+/g, ' ').trim();
    const content = String(options.content || '').trim();
    if (!title || !content) {
        throw new Error('Se requieren --title y --content para guardar una nota de memoria.');
    }

    await initMemory(root);
    const today = new Date().toISOString().slice(0, 10);
    const evidence = String(options.evidence || '').replace(/\s+/g, ' ').trim();
    const tags = Array.isArray(options.tags) ? options.tags : [];

    const body = `---
title: ${yamlScalar(title)}
date: ${today}
tags: [${tags.map(yamlScalar).join(', ')}]${evidence ? `\nevidence: ${yamlScalar(evidence)}` : ''}
---

# ${title}

${content}
`;
    const relativePath = await writeNew(root, MEMORY_DIR, `${today}-${slugify(title)}`, '.md', body);
    await updateIndex(root);
    return {
        saved: true,
        path: relativePath,
        sha256: sha256(body)
    };
}

export async function searchMemory(targetDir = process.cwd(), query = '') {
    const root = path.resolve(targetDir);
    const memDir = path.join(root, MEMORY_DIR);
    const plain = (text) => text.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const q = String(query || '').trim();
    const words = plain(q).split(/\s+/).filter(Boolean);

    const matches = [];
    for (const file of await noteFiles(memDir)) {
        const text = await readFile(path.join(memDir, file), 'utf8');
        const haystack = plain(`${file}\n${text}`);
        if (words.every((word) => haystack.includes(word))) {
            matches.push({
                path: `${MEMORY_DIR}/${file}`,
                bytes: Buffer.byteLength(text, 'utf8'),
                preview: text.split(/\r?\n/).filter(Boolean).slice(0, 4).join(' ').slice(0, 160)
            });
        }
    }

    return {root, query: q, matches};
}

export async function createCheckpoint(targetDir = process.cwd(), options = {}) {
    const root = path.resolve(targetDir);
    const label = String(options.label || 'checkpoint').trim();
    await initMemory(root);

    const timestamp = new Date().toISOString();
    const id = `${timestamp.slice(0, 10)}-${slugify(label)}-${Date.now().toString(36)}`;
    const evidence = [options.evidence || []].flat().map((item) => typeof item === 'string' ? item.trim() : item).filter(Boolean);
    const status = options.status || 'UNVERIFIED';
    if (status === 'VERIFIED' && !evidence.length) {
        throw new Error('Un checkpoint VERIFIED necesita evidencia: el comando que ejecutaste y su resultado (--evidence).');
    }
    const payload = {
        schemaVersion: 1,
        id,
        label,
        createdAt: timestamp,
        commit: currentCommit(root),
        status,
        notes: options.notes || '',
        evidence
    };
    const serialized = `${JSON.stringify(payload, null, 2)}\n`;
    const relativePath = `${CHECKPOINTS_DIR}/${id}.json`;
    await writeFile(path.join(root, relativePath), serialized, 'utf8');

    return {
        ...payload,
        path: relativePath,
        sha256: sha256(serialized)
    };
}

const UNSAFE_LEARNING_PATTERNS = [
    /\bcurl\b[^\n|]*\|\s*(?:ba)?sh\b/i,
    /\bwget\b[^\n|]*\|\s*(?:ba)?sh\b/i,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /\b(?:ghp_|github_pat_|npm_|sk-)[A-Za-z0-9_-]{20,}\b/
];

const isUnsafeLearning = (text) => UNSAFE_LEARNING_PATTERNS.some((unsafe) => unsafe.test(text)) || findSecrets(text).length > 0;

async function readLearningStore(root) {
    const file = path.join(root, LEARNING_FILE);
    try {
        return JSON.parse(await readFile(file, 'utf8'));
    } catch {
        return {schemaVersion: 1, policy: 'quarantine-until-human-review', candidates: []};
    }
}

export async function recordLearningCandidate(targetDir = process.cwd(), options = {}) {
    const root = path.resolve(targetDir);
    const title = String(options.title || '').trim();
    const lesson = String(options.lesson || '').trim();
    const evidence = String(options.evidence || '').trim();
    if (!title || !lesson) {
        throw new Error('Se requieren --title y --lesson para registrar un candidato de aprendizaje.');
    }

    // La evidencia también se guarda y se copia a la memoria al promover.
    if ([title, lesson, evidence].some(isUnsafeLearning)) {
        throw new Error('Candidato rechazado por seguridad: contiene un patrón de secreto o ejecución remota insegura.');
    }

    const store = await readLearningStore(root);
    const id = `learn-${slugify(title)}-${Date.now().toString(36)}`;
    const entry = {
        id,
        title,
        lesson,
        evidence: evidence || 'observado en sesión local',
        status: 'candidate', // NUNCA es instrucción confiable hasta revisión y promoción humana explícita
        trusted: false,
        createdAt: new Date().toISOString()
    };
    store.candidates.push(entry);

    const file = path.join(root, LEARNING_FILE);
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, `${JSON.stringify(store, null, 2)}\n`, 'utf8');

    return entry;
}

export async function listLearningCandidates(targetDir = process.cwd()) {
    const root = path.resolve(targetDir);
    const store = await readLearningStore(root);
    return {root, policy: store.policy, candidates: store.candidates};
}

export async function promoteLearningCandidate(targetDir = process.cwd(), candidateId, options = {}) {
    if (options.approved !== true) {
        throw new Error('Promover un aprendizaje requiere aprobación humana: --approve y, para que conste quién revisó, --approved-by <nombre>.');
    }
    const root = path.resolve(targetDir);
    const store = await readLearningStore(root);
    const candidate = store.candidates.find((c) => c.id === candidateId);
    if (!candidate) {
        throw new Error(`Candidato de aprendizaje no encontrado: ${candidateId}`);
    }
    if (candidate.status === 'promoted') {
        throw new Error(`Ese candidato ya se promovió: ${candidate.promotedPath}`);
    }

    // `--approve` también lo puede pasar un agente: solo se anota una revisión si se dice de quién fue.
    const approvedBy = String(options.approvedBy || '').replace(/\s+/g, ' ').trim() || null;

    if ([candidate.title, candidate.lesson, candidate.evidence || ''].some(isUnsafeLearning)) {
        throw new Error('Promoción bloqueada por control de seguridad.');
    }

    const saved = await saveMemoryEntry(root, {
        title: `Lección: ${candidate.title}`,
        content: `${candidate.lesson}\n\n- **Evidencia original:** ${candidate.evidence}\n- **ID candidato:** \`${candidate.id}\`\n- **Promovido:** ${approvedBy ? `con la revisión declarada de ${approvedBy}` : 'sin constancia de quién lo revisó'}`,
        tags: ['learning', approvedBy ? 'reviewed' : 'unreviewed']
    });

    candidate.status = 'promoted';
    candidate.trusted = Boolean(approvedBy);
    candidate.approvedBy = approvedBy;
    candidate.promotedAt = new Date().toISOString();
    candidate.promotedPath = saved.path;

    const file = path.join(root, LEARNING_FILE);
    await writeFile(file, `${JSON.stringify(store, null, 2)}\n`, 'utf8');

    return {promoted: true, candidate, memoryPath: saved.path};
}
