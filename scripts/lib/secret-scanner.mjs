import {spawnSync} from 'node:child_process';
import {lstat, open, readdir} from 'node:fs/promises';
import path from 'node:path';

// El primer grupo, si existe, es la parte aleatoria: con ella se decide si el valor es de ejemplo.
const TOKENS = [
    ['PRIVATE_KEY', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----(?:\s|\\r|\\n)*(?:[\w-]+: [^\n]*\n\s*)*([A-Za-z0-9+/=]{32,})/g],
    ['GITHUB_TOKEN', /\bgh[pousr]_([A-Za-z0-9]{30,})\b/g],
    ['GITHUB_PAT', /\bgithub_pat_([A-Za-z0-9_]{40,})\b/g],
    ['GITLAB_TOKEN', /\bglpat-([\w-]{20,})/g],
    ['NPM_TOKEN', /\bnpm_([A-Za-z0-9]{30,})\b/g],
    ['PYPI_TOKEN', /\bpypi-AgEI([\w-]{50,})/g],
    ['ANTHROPIC_KEY', /\bsk-ant-[a-z0-9]+-([\w-]{40,})/g],
    ['OPENAI_KEY', /\bsk-(?:proj|svcacct|admin)-([\w-]{40,})/g],
    ['OPENAI_STYLE_KEY', /\bsk-([A-Za-z0-9]{32,})\b/g],
    ['GROQ_KEY', /\bgsk_([A-Za-z0-9]{40,})\b/g],
    ['HUGGINGFACE_TOKEN', /\bhf_([A-Za-z0-9]{30,})\b/g],
    ['GOOGLE_API_KEY', /\bAIza([\w-]{35})(?![\w-])/g],
    ['GOOGLE_CLIENT_SECRET', /\bGOCSPX-([\w-]{28})(?![\w-])/g],
    ['AWS_ACCESS_KEY', /\b(?:AKIA|ASIA)([0-9A-Z]{16})\b/g],
    ['AWS_SECRET_KEY', /aws_secret_access_key["']?\s*[:=]\s*["']?([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+])/gi],
    ['AZURE_STORAGE_KEY', /\bAccountKey=([A-Za-z0-9+/]{86}==)/g],
    ['SLACK_TOKEN', /\b(?:xox[abeprs]|xapp)-([\w-]{20,})/g],
    ['SLACK_WEBHOOK', /hooks\.slack\.com\/services\/(T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,})/g],
    ['STRIPE_LIVE_KEY', /\b(?:sk|rk)_live_([A-Za-z0-9]{20,})\b/g],
    ['SENDGRID_KEY', /\bSG\.([\w-]{22}\.[\w-]{43})(?![\w-])/g],
    ['DIGITALOCEAN_TOKEN', /\bdo[opr]_v1_([a-f0-9]{64})\b/g]
];
const URL_CREDENTIAL = /\b[a-z][a-z0-9+.-]{1,20}:\/\/([^\s:@/'"`<>]*):([^\s@/'"`<>]{6,})@([^\s:/'"`?#,)<>\\]+)/gi;
const ENV_ASSIGNMENT = /^[ \t]*(?:export[ \t]+)?(\w*(?:SECRET|PASSWORD|PASSWD|TOKEN|API_?KEY|PRIVATE_?KEY)\w*)[ \t]*=[ \t]*(.+)$/gim;

// Convenciones que ya usan otros escáneres, para marcar a mano un valor ficticio.
const ALLOWED_LINE = /gitleaks:allow|pragma: allowlist secret|kronforge:secreto-ficticio/;
const PLACEHOLDER = /example|ejemplo|placeholder|change[_-]?me|cambia|your[_-]|dummy|fake|redacted|xxxx|\*{3}|\.\.\.|[<>{}]|\$[\w(]|%\(/i;
const COMMON_WORDS = new Set(['password', 'passwd', 'secret', 'postgres', 'postgresql', 'contraseña', 'contrasena', 'username', 'testing', 'development']);
const LOCAL_HOST = /^(?:localhost|127\.|0\.0\.0\.0|\[|host\.docker\.internal$|[^.]+$)|(?:^|\.)example\.\w+$|\.(?:example|invalid|test|local|localhost)$/i;
const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|fixtures?|mocks?|examples?|samples?)\/|(?:^|\/)(?:test_[^/]*|tests?\.\w+|conftest\.py|[^/]*[._-](?:test|spec)s?\.\w+|\.env\.(?:test|ci)[^/]*)$/i;
const ENV_FILE = /(?:^|\/)(?:\.env(?:\.[^/]+)?|[^/]+\.env)$/i;
const ENV_TEMPLATE = /example|sample|template|dist|default|ejemplo|plantilla/i;

// Valores que nadie recibe de un proveedor: marcadores, repeticiones y secuencias como 1234567890ABCDEF.
function isSynthetic(value) {
    if (PLACEHOLDER.test(value) || new Set(value).size <= 5) return true;
    let steps = 0;
    for (let i = 1; i < value.length; i++) {
        const [a, b] = [value.charCodeAt(i - 1), value.charCodeAt(i)];
        if (b === a || b === a + 1 || (value[i - 1] === '9' && value[i] === '0') || (value[i - 1] === '0' && /[aA]/.test(value[i]))) steps += 1;
    }
    return steps / (value.length - 1) >= 0.5;
}

// Devuelve tipo y línea, nunca el valor.
export function findSecrets(text, file = '') {
    const found = [];
    const report = (id, index) => {
        const start = text.lastIndexOf('\n', index - 1) + 1;
        const end = text.indexOf('\n', index);
        if (ALLOWED_LINE.test(text.slice(start, end < 0 ? undefined : end))) return;
        const line = text.slice(0, index).split('\n').length;
        if (!found.some((item) => item.id === id && item.line === line)) found.push({id, line});
    };

    for (const [id, regex] of TOKENS) {
        for (const match of text.matchAll(regex)) if (!isSynthetic(match[1])) report(id, match.index);
    }
    // Estas dos reglas miran el contexto y no un formato de proveedor: en datos de prueba solo harían ruido.
    if (TEST_FILE.test(file)) return found;
    for (const match of text.matchAll(URL_CREDENTIAL)) {
        const [, user, password, host] = match;
        const trivial = password.toLowerCase() === user.toLowerCase() || COMMON_WORDS.has(password.toLowerCase());
        if (!trivial && !isSynthetic(password) && !LOCAL_HOST.test(host) && !PLACEHOLDER.test(host)) report('URL_CREDENTIAL', match.index);
    }
    if (ENV_FILE.test(file) && !ENV_TEMPLATE.test(path.posix.basename(file))) {
        for (const match of text.matchAll(ENV_ASSIGNMENT)) {
            const [, name, raw] = match;
            const value = raw.trim().replace(/^(["'])(.*)\1.*$/, '$2').replace(/\s+#.*$/, '');
            if (/_(?:FILE|PATH|URL|URI|HOST|TTL|NAME|ID|HEADER|ALGORITHM)$|EXPIR|LIFETIME/i.test(name) || value.length < 12 || /\s|:\/\//.test(value)) continue;
            if (!COMMON_WORDS.has(value.toLowerCase()) && !isSynthetic(value)) report('ENV_CREDENTIAL', match.index);
        }
    }
    return found;
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', 'coverage', '.venv', 'venv', 'target']);
const MAX_FILES = 20_000;
const MAX_BYTES = 10 * 1024 * 1024;

async function walk(root, folder = '') {
    const files = [];
    for (const entry of await readdir(path.join(root, folder), {withFileTypes: true}).catch(() => [])) {
        const relative = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) files.push(...await walk(root, relative));
        else if (entry.isFile()) files.push(relative);
        if (files.length > MAX_FILES) break;
    }
    return files;
}

// Con Git, lo versionado y lo que se versionaría. Un `.env` ignorado está donde debe y no se lee.
async function listFiles(root) {
    const git = spawnSync('git', ['-C', root, 'ls-files', '-z', '-co', '--exclude-standard'], {encoding: 'utf8', maxBuffer: 256 * 1024 * 1024});
    const listed = git.status === 0 ? [...new Set(git.stdout.split('\0').filter(Boolean))] : [];
    return listed.length ? {source: 'git', files: listed} : {source: 'carpeta', files: await walk(root)};
}

// Lee por contenido y no por extensión. `null` si es binario.
async function readText(file, size) {
    const handle = await open(file);
    try {
        const head = Buffer.alloc(Math.min(size, 8192));
        await handle.read(head, 0, head.length, 0);
        const utf16 = head[0] === 0xff && head[1] === 0xfe;
        if (!utf16 && head.includes(0)) return null;
        if (size > MAX_BYTES) throw new Error('demasiado grande');
        const bytes = Buffer.alloc(size);
        await handle.read(bytes, 0, size, 0);
        return bytes.toString(utf16 ? 'utf16le' : 'utf8');
    } finally {
        await handle.close();
    }
}

// Recorre los archivos de texto del repositorio. `unread` son los que no se pudieron leer enteros.
export async function readRepositoryText(root) {
    const {source, files} = await listFiles(root);
    const candidates = files.filter((file) => !file.startsWith('.kronforge/history/'));
    const texts = new Map();
    const unread = candidates.slice(MAX_FILES);
    const pending = candidates.slice(0, MAX_FILES);
    for (let i = 0; i < pending.length; i += 64) {
        await Promise.all(pending.slice(i, i + 64).map(async (file) => {
            const absolute = path.join(root, file);
            // Git también lista archivos ya borrados, submódulos y enlaces.
            const stat = await lstat(absolute).catch(() => null);
            if (!stat?.isFile()) return;
            try {
                const text = await readText(absolute, stat.size);
                if (text !== null) texts.set(file, text);
            } catch {
                unread.push(file);
            }
        }));
    }
    return {source, texts: new Map([...texts].sort(([left], [right]) => left < right ? -1 : 1)), unread: unread.sort()};
}
