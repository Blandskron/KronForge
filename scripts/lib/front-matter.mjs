// Detecta front matter que un lector YAML estricto rechaza o recorta. Los lectores propios de KronForge son
// tolerantes; un cliente que no lo es puede cargar el skill sin su descripción, que es lo que decide si se usa.
// No es un analizador YAML completo: cubre mapas, listas, textos, bloques y colecciones en línea.

const BLOCK = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const SEPARATOR = /:(?=\s|$)/;
const QUOTED = /"(?:[^"\\]|\\.)*(?:"|$)|'(?:[^']|'')*(?:'|$)/g;
const ESCAPE = /\\(?!["/ 0abtnvfreNLP_\t]|x[\da-fA-F]{2}|u[\da-fA-F]{4}|U[\da-fA-F]{8}|$)/;
// En estos campos un « #» casi siempre es parte del texto, no un comentario.
const PROSE = new Set(['name', 'description']);

const badEscape = (text) => ESCAPE.test(text.replaceAll('\\\\', ''));
const leftover = (text) => text.trim() !== '' && !/^\s+#/.test(text);

// Posición de la comilla que cierra, o -1 si sigue abierta.
function closingQuote(text, quote, from = 0) {
    for (let i = from; i < text.length; i += 1) {
        if (quote === '"' && text[i] === '\\') i += 1;
        else if (text[i] === quote && quote === "'" && text[i + 1] === "'") i += 1;
        else if (text[i] === quote) return i;
    }
    return -1;
}

// Avanza dentro de [ ] o { } y devuelve la posición donde se cierra, o -1 si continúa en la línea siguiente.
function closingFlow(text, state) {
    for (let i = 0; i < text.length; i += 1) {
        const before = text[i - 1] ?? ' ';
        if (state.quote || '"\''.includes(text[i]) && /[[{,:\s]/.test(before)) {
            const end = closingQuote(text, state.quote ?? text[i], state.quote ? i : i + 1);
            state.quote = end < 0 ? state.quote ?? text[i] : null;
            if (end < 0) return -1;
            i = end;
        } else if (text[i] === '#' && /\s/.test(before)) return -1;
        else if ('[{'.includes(text[i])) state.depth += 1;
        else if (']}'.includes(text[i]) && (state.depth -= 1) === 0) return i;
    }
    return -1;
}

export function frontMatterProblems(source) {
    const match = String(source).match(BLOCK);
    if (!match) return [];

    const problems = [];
    const maps = [];
    let lists = [];
    let open = null;
    let previous = null;
    let line = 1;
    const report = (message, at = line) => problems.push({line: at, message});

    const checkPlain = (text, key, continues) => {
        if (!continues && /^(?:[,\]}%@`*&]|!(?!!)|[-?:](?:\s|$))/.test(text)) report(`«${text[0]}» al inicio de un valor necesita comillas`);
        const comment = text.search(/(?:^|\s)#/);
        if (SEPARATOR.test(comment < 0 ? text : text.slice(0, comment))) report(`${key ? `${key} ` : ''}contiene «: » sin comillas`);
        if (comment >= 0 && PROSE.has(key)) report(`${key} se corta en « #» porque no lleva comillas`);
    };
    const checkFlow = (text) => {
        const bare = text.replace(QUOTED, '""');
        const quoted = (text.match(QUOTED) ?? []).filter((part) => part[0] === '"').join(' ');
        if (/[[{,]\s*[,%@`*&!|>]/.test(bare)) report('un elemento de la lista está vacío o empieza con un carácter reservado');
        if (/[[{,:]\s*""\s*[^\s,\]}:#]/.test(bare)) report('hay texto después de cerrar las comillas');
        if (badEscape(quoted)) report('usa una barra invertida que YAML no reconoce entre comillas dobles');
    };

    for (let raw of match[1].split(/\r?\n/)) {
        line += 1;
        if (open?.type === 'block') {
            const column = raw.search(/\S/);
            if (column < 0 || column > open.parent) continue;
            open = null;
        }
        if (open) {
            const end = open.type === 'quote' ? closingQuote(raw, open.quote) : closingFlow(raw, open);
            if (open.type === 'flow') checkFlow(raw);
            else if (open.quote === '"' && badEscape(end < 0 ? raw : raw.slice(0, end))) report('usa una barra invertida que YAML no reconoce entre comillas dobles');
            if (end < 0) continue;
            if (leftover(raw.slice(end + 1))) report('hay texto después de cerrar el valor');
            open = null;
            continue;
        }
        if (raw.replace(QUOTED, '').replace(/(?:^| )#.*$/, '').includes('\t')) {
            report('usa una tabulación fuera de comillas');
            raw = raw.replaceAll('\t', ' ');
        }

        let indent = raw.search(/\S/);
        let body = raw.trim();
        if (!body || body.startsWith('#')) continue;
        if (previous && indent > previous.parent && previous.kind !== 'empty') {
            if (previous.kind === 'plain') checkPlain(body, previous.key, true);
            else report('la sangría no corresponde a ningún nivel');
            continue;
        }

        let dash = null;
        const dashes = body.match(/^(?:-(?:\s+|$))+/)?.[0];
        if (dashes) {
            const first = indent;
            const starts = previous?.kind === 'empty' && first >= previous.parent + (previous.key === undefined ? 1 : 0);
            if (!starts && !lists.includes(first)) report(previous ? 'el elemento no pertenece a ninguna lista' : 'debe empezar con una clave');
            // En «- - a» cada guion abre una lista dentro de la anterior.
            const columns = [...dashes.matchAll(/-/g)].map((found) => first + found.index);
            lists = [...lists.filter((column) => column < first), ...columns];
            while (maps.at(-1)?.indent > first) maps.pop();
            dash = columns.at(-1);
            indent += dashes.length;
            body = body.slice(dashes.length);
        }
        if (dash !== null && (!body || body.startsWith('#'))) {
            previous = {parent: dash, kind: 'empty'};
            continue;
        }

        let key;
        let value = body;
        if (/^["']/.test(body)) {
            const end = closingQuote(body, body[0], 1);
            const after = end < 0 ? null : body.slice(end + 1).match(/^\s*:(?=\s|$)/);
            if (after) { key = body.slice(1, end); value = body.slice(end + 1 + after[0].length); }
        } else if (!/^[[{]/.test(body)) {
            const at = body.search(SEPARATOR);
            if (at > 0 && !/\s#/.test(body.slice(0, at))) { key = body.slice(0, at).trimEnd(); value = body.slice(at + 1); }
        }

        // Un valor puede empezar en la línea siguiente a su clave.
        const below = key === undefined && dash === null && previous?.kind === 'empty' && indent > previous.parent;
        if (key === undefined && dash === null && !below) {
            report('falta «: » después de la clave');
            previous = {parent: indent, kind: 'closed'};
            continue;
        }

        if (key !== undefined) {
            if (/^(?:[,\]}%@`*&!|>]|\?\s)/.test(body)) report(`«${body[0]}» al inicio de una clave necesita comillas`);
            if (dash === null) lists = lists.filter((column) => column < indent);
            const opened = maps.length > 0;
            while (maps.at(-1)?.indent > indent) maps.pop();
            if (maps.at(-1)?.indent !== indent) {
                if (opened && dash === null && !(previous?.kind === 'empty' && indent > previous.parent)) report('la sangría no corresponde a ningún nivel');
                maps.push({indent, keys: new Set()});
            }
            if (maps.at(-1).keys.has(key)) report(`la clave ${key} está repetida`);
            maps.at(-1).keys.add(key);
        }

        const owner = below ? previous.key : key;
        const parent = below ? previous.parent : key === undefined ? dash : indent;
        value = value.trim();
        previous = {parent, key: owner, kind: 'closed'};
        if (!value || value.startsWith('#')) {
            if (value && PROSE.has(owner)) report(`${owner} queda vacío porque « #» inicia un comentario`);
            previous.kind = 'empty';
        } else if (/^[|>]/.test(value)) {
            if (!/^[|>](?:[1-9][+-]?|[+-][1-9]?)?(?:\s+#.*)?$/.test(value)) report(`«${value[0]}» al inicio de un valor necesita comillas`);
            open = {type: 'block', parent};
        } else if (/^["']/.test(value)) {
            const end = closingQuote(value, value[0], 1);
            if (value[0] === '"' && badEscape(end < 0 ? value : value.slice(0, end))) report('usa una barra invertida que YAML no reconoce entre comillas dobles');
            if (end < 0) open = {type: 'quote', quote: value[0], line};
            else if (leftover(value.slice(end + 1))) report('hay texto después de cerrar las comillas');
        } else if (/^[[{]/.test(value)) {
            const state = {type: 'flow', depth: 0, quote: null, line};
            const end = closingFlow(value, state);
            checkFlow(value);
            if (end < 0) open = state;
            else if (leftover(value.slice(end + 1))) report('hay texto después de cerrar la lista');
        } else {
            checkPlain(value, owner, false);
            previous.kind = 'plain';
        }
    }

    if (open && open.type !== 'block') report(open.type === 'quote' ? 'las comillas no se cierran' : 'la lista en línea no se cierra', open.line);
    return problems;
}

// Texto de un campo de primer nivel, también si ocupa varias líneas. No sirve para listas ni mapas.
export function frontMatterText(source, key) {
    const lines = (String(source).match(BLOCK)?.[1] ?? '').split(/\r?\n/);
    const at = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (at < 0) return '';
    const parts = [lines[at].slice(key.length + 1).trim()];
    for (let i = at + 1; i < lines.length && /^(?:\s|$)/.test(lines[i]); i += 1) parts.push(lines[i].trim());
    if (/^[|>]/.test(parts[0])) parts.shift();
    return parts.join(' ').trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
}

// Devuelve el texto tal cual si YAML lo lee igual y entre comillas si no.
export function yamlScalar(value) {
    const text = String(value);
    const changesType = /^(?:true|false|yes|no|on|off|null|~|=|<<|[-+.]?\d[\d.,:_oxXeEa-fA-F+-]*|[-+]?\.(?:inf|nan))$/i.test(text);
    const safe = text !== '' && text === text.trim() && !/[\p{Cc}\u2028\u2029\uFEFF]/u.test(text) && !/^["'[{|>#!]/.test(text)
        && !/\s#/.test(text) && !changesType && frontMatterProblems(`---\nvalor: ${text}\n---\n`).length === 0;
    if (safe) return text;
    // JSON deja sin escapar algunos saltos de línea y marcas que YAML sí interpreta.
    return JSON.stringify(text).replace(/[\x7f-\x9f\u2028\u2029\uFEFF]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
