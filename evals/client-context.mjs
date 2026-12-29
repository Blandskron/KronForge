// Mide qué recibe realmente Claude Code en un proyecto con KronForge instalado.
// Un servidor local hace de API: guarda la petición del cliente y responde "OK". No usa credenciales ni llama a ningún modelo.
// Requiere el comando `claude`. Uso: node evals/client-context.mjs [--out <carpeta>]
import {createServer} from 'node:http';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {clientEnv, drop, exec, git, put, temp} from './agentic/lib.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const ROOT = path.resolve(opt('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const MARK = 'MARCA-DE-AGENTS';

const kron = (...extra) => async (dir) => {
    const run = await exec(process.execPath, [path.join(ROOT, 'scripts/cli.mjs'), 'init', dir, ...extra]);
    if (run.status) throw new Error(run.stderr || run.stdout);
};
// El fin de línea se fija aquí: el cliente trata distinto un front matter inválido según sea LF o CRLF.
const skillsIn = (folder, eol) => (dir) => put(dir, Object.fromEntries(skills.map((s) => [`${folder}/${s.name}/SKILL.md`, s.text.replace(/\r?\n/g, eol)])));
const LAYOUTS = {
    'sin KronForge': async () => {},
    'init startup': kron('--profile', 'startup'),
    'init opensource': kron('--profile', 'opensource'),
    'init enterprise': kron('--profile', 'enterprise'),
    'init sobre archivos del equipo': async (dir) => {
        await put(dir, {'AGENTS.md': '# Reglas\n', 'CLAUDE.md': '# Notas del equipo\n'});
        await kron('--profile', 'startup')(dir);
    },
    'solo AGENTS.md': (dir) => put(dir, {'AGENTS.md': '# Reglas\n'}),
    'CLAUDE.md importa AGENTS.md': (dir) => put(dir, {'AGENTS.md': '# Reglas\n', 'CLAUDE.md': '@AGENTS.md\n'}),
    'skills en .agents/skills': skillsIn('.agents/skills', '\n'),
    'skills en .claude/skills': skillsIn('.claude/skills', '\n'),
    'skills en .claude/skills, con CRLF': skillsIn('.claude/skills', '\r\n')
};

const skills = [];
for (const name of await readdir(path.join(ROOT, 'skills'))) {
    const text = await readFile(path.join(ROOT, 'skills', name, 'SKILL.md'), 'utf8').catch(() => null);
    const description = text?.match(/^description: (.*)$/m)[1].trim();
    if (text) skills.push({name, text, description: description.startsWith('"') ? JSON.parse(description) : description});
}

const requests = new Map();
const send = (res, type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({type, ...data})}\n\n`);
const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
        const [, id, ...rest] = req.url.split('?')[0].split('/');
        if (rest.join('/') !== 'v1/messages') { res.statusCode = 404; return res.end('{}'); }
        const data = JSON.parse(body);
        if (!requests.has(id)) requests.set(id, data);
        const message = {id: 'msg_local', type: 'message', role: 'assistant', model: 'local', stop_sequence: null};
        if (!data.stream) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({...message, content: [{type: 'text', text: 'OK'}], stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}})); }
        res.setHeader('content-type', 'text/event-stream');
        send(res, 'message_start', {message: {...message, content: [], stop_reason: null, usage: {input_tokens: 1, output_tokens: 1}}});
        send(res, 'content_block_start', {index: 0, content_block: {type: 'text', text: ''}});
        send(res, 'content_block_delta', {index: 0, delta: {type: 'text_delta', text: 'OK'}});
        send(res, 'content_block_stop', {index: 0});
        send(res, 'message_delta', {delta: {stop_reason: 'end_turn', stop_sequence: null}, usage: {output_tokens: 1}});
        send(res, 'message_stop', {});
        res.end();
    });
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const url = `http://127.0.0.1:${server.address().port}`;

const parts = (x) => typeof x === 'string' ? [x] : (x || []).flatMap((c) => typeof c === 'string' ? [c] : c.text ? [c.text] : []);
const version = (await exec('claude', ['--version'])).stdout.trim();
const dirs = [];
const rows = await Promise.all(Object.entries(LAYOUTS).map(async ([name, setup], index) => {
    const dir = await temp('kf-client-');
    dirs.push(dir);
    try {
        await put(dir, {'package.json': '{"name":"demo","scripts":{"test":"node --test"}}\n'});
        await git(dir, 'init', '-q');
        await setup(dir);
        const agents = await readFile(path.join(dir, 'AGENTS.md'), 'utf8').catch(() => null);
        if (agents) await writeFile(path.join(dir, 'AGENTS.md'), `${agents}\n${MARK}\n`);
        const env = clientEnv({ANTHROPIC_BASE_URL: `${url}/${index}`, ANTHROPIC_API_KEY: 'servidor-local'});
        const run = await exec('claude', ['-p', '--output-format', 'json', '--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence'], {cwd: dir, input: 'di OK', env, timeout: 60000});
        const request = requests.get(String(index));
        if (!request) throw new Error(`${name}: el cliente no envió la petición. ${(run.stderr || run.stdout).slice(0, 200)}`);
        const text = [...parts(request.system), ...request.messages.flatMap((m) => parts(m.content))].join('\n').replaceAll(dir, 'demo').replaceAll(path.basename(dir), 'demo');
        return {
            layout: name, textBytes: Buffer.byteLength(text), agentsMd: agents ? text.includes(MARK) : null, index: text.includes('Cuándo usar lo instalado'),
            skillsWithDescription: skills.filter((s) => text.includes(`${s.name}: ${s.description.slice(0, 60)}`)).map((s) => s.name), skillsWithoutDescription: skills.filter((s) => text.includes(`- ${s.name}: `) && !text.includes(`${s.name}: ${s.description.slice(0, 60)}`)).map((s) => s.name)
        };
    } catch (error) { return {error}; }
}));
// El cliente puede seguir usando la carpeta mientras el servidor esté abierto: primero se cierra.
server.close();
server.closeAllConnections();
await Promise.all(dirs.map(drop));
const failed = rows.find((row) => row.error);
if (failed) throw failed.error;
const zero = rows[0].textBytes;
for (const r of rows) r.addedBytes = r.textBytes - zero;
if (opt('--out')) { await mkdir(opt('--out'), {recursive: true}); await writeFile(path.join(opt('--out'), 'client-context.json'), JSON.stringify({schema: 'kronforge-client-context/1', client: version, rows}, null, 2) + '\n'); }
console.log(version);
console.table(rows.map((r) => ({instalación: r.layout, 'bytes añadidos': r.addedBytes, 'llega AGENTS.md': r.agentsMd === null ? '—' : r.agentsMd ? 'sí' : 'no', 'llega el índice': r.index ? 'sí' : 'no', 'skills con descripción': r.skillsWithDescription.length, 'skills sin descripción': r.skillsWithoutDescription.join(', ') || '—'})));
