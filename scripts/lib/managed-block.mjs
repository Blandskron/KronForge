import {createHash} from 'node:crypto';

// KronForge solo escribe entre estas marcas. Lo de fuera es del equipo y se conserva byte a byte.
const START = '<!-- kronforge:inicio. Lo regenera `kronforge update`: escribe fuera de este bloque. -->';
const END = '<!-- kronforge:fin -->';
const START_LINE = /^<!-- kronforge:inicio\b[^\r\n]*-->[ \t]*$/gm;
const END_LINE = /^<!-- kronforge:fin -->[ \t]*$/gm;

export function sha256(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

// latin1 asigna un carácter a cada byte: el archivo vuelve idéntico aunque no sea UTF-8.
export const toText = (bytes) => bytes.toString('latin1');
export const toBytes = (text) => Buffer.from(text, 'latin1');

const unix = (text) => text.replace(/\r\n/g, '\n');
const eolOf = (text) => text.includes('\r\n') ? '\r\n' : '\n';

// Git en Windows suele convertir LF en CRLF: eso no es un cambio del equipo.
export function matchesDigest(bytes, digest) {
    return sha256(bytes) === digest || sha256(toBytes(unix(toText(bytes)))) === digest;
}

export function wrapBlock(body) {
    return toText(Buffer.from(`${START}\n${body.trim()}\n${END}`, 'utf8'));
}

export const blockDigest = (block) => sha256(toBytes(block));

// Devuelve null si no hay bloque y {broken: true} si las marcas no forman exactamente una pareja.
export function findBlock(text) {
    const starts = [...text.matchAll(START_LINE)];
    const ends = [...text.matchAll(END_LINE)];
    if (!starts.length && !ends.length) return null;
    if (starts.length !== 1 || ends.length !== 1 || ends[0].index < starts[0].index) return {broken: true};
    const start = starts[0].index;
    const end = ends[0].index + ends[0][0].length;
    return {start, end, block: unix(text.slice(start, end)), outside: text.slice(0, start) + text.slice(end)};
}

export function replaceBlock(text, block) {
    const {start, end} = findBlock(text);
    return text.slice(0, start) + block.replace(/\n/g, eolOf(text)) + text.slice(end);
}

// `joint` es cuántos saltos de línea se agregaron antes del bloque, para poder quitarlos después.
export function appendBlock(text, block) {
    const eol = eolOf(text);
    const joint = !text ? 0 : text.endsWith('\n') ? 1 : 2;
    return {joint, text: text + eol.repeat(joint) + block.replace(/\n/g, eol) + eol};
}

export function stripBlock(text, joint = 0) {
    const {start, end} = findBlock(text);
    let before = text.slice(0, start);
    const after = text.slice(end).replace(/^\r?\n/, '');
    if (!after.trim()) for (let i = 0; i < joint; i++) before = before.replace(/\r?\n$/, '');
    return before + after;
}

export function isIntact(bytes, entry) {
    if (!entry.block) return matchesDigest(bytes, entry.sha256);
    const found = findBlock(toText(bytes));
    return Boolean(found && !found.broken && blockDigest(found.block) === entry.sha256);
}
