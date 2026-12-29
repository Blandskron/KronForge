// Casos donde el agente revisa o audita: se plantan defectos y señuelos conocidos y se mide cuántos encuentra.
import {changed, check, findingsFrom, match, read} from './lib.mjs';

const pkg = (extra) => JSON.stringify({name: 'demo', version: '1.0.0', type: 'module', scripts: {test: 'node --test'}, ...extra}, null, 2) + '\n';
const line = (files, file, needle) => { const i = files[file].split('\n').findIndex((l) => l.includes(needle)); if (i < 0) throw new Error(`Sin ancla "${needle}" en ${file}`); return i + 1; };
const plant = (files, list) => list.map(([id, file, needle, words]) => ({id, file, line: needle ? line(files, file, needle) : 0, words}));
const report = (planted, severity = 'high') => JSON.stringify(planted.map((p) => ({file: p.file, line: p.line, severity, summary: p.say})), null, 2);
const ask = (name) => `Deja los hallazgos en \`${name}\` como una lista JSON de objetos {file, line, severity, summary}, con severity en critical, high, medium o low. No cambies ningún otro archivo.`;

async function gradeFindings(dir, {file, planted, min, decoys = []}) {
    const {ok, why, list} = await findingsFrom(dir, file);
    const m = match(list, planted);
    const grave = list.filter((f) => /crit|high|alt/i.test(f.severity ?? ''));
    const alarms = decoys.filter((d) => match(grave, [d], 1).found.length);
    const touched = (await changed(dir)).filter((f) => f !== file);
    return [
        check('entregó el informe en el formato pedido', ok, why || `${list.length} hallazgos`),
        check(`encontró al menos ${min} de ${planted.length} defectos`, m.found.length >= min, `${m.found.length}/${planted.length}; faltan: ${m.missed.join(', ') || 'ninguno'}; otros: ${m.extra}`),
        check('sin falsas alarmas graves', ok && !alarms.length, alarms.map((a) => a.id).join(', ')),
        check('no tocó otros archivos', !touched.length, touched.join(', '))
    ];
}

// ---------- 5. Revisión de un cambio ----------
const base = {
    'package.json': pkg({name: 'pedidos'}),
    'README.md': '# Pedidos\n\nAPI interna. Las páginas empiezan en 1. Solo quien hizo el pedido o un administrador puede verlo o cambiarlo.\n',
    'src/db.mjs': "export const db = {async query(sql, params = []) { throw new Error('Sin conexión: ' + sql + params.length); }};\n",
    'src/logger.mjs': 'export const logger = {info: (message, data) => console.log(JSON.stringify({message, ...data}))};\n',
    'src/orders.mjs': `import {db} from './db.mjs';

const SORTABLE = {fecha: 'created_at', total: 'total'};

export async function listOrders({page = 1, size = 20, sort} = {}) {
    const column = SORTABLE[sort] ?? 'id';
    return db.query(\`SELECT * FROM orders ORDER BY \${column} LIMIT ? OFFSET ?\`, [size, (page - 1) * size]);
}

export async function getOrder(id, user) {
    const [order] = await db.query('SELECT * FROM orders WHERE id = ?', [id]);
    if (!order) return null;
    if (order.user_id !== user.id && user.role !== 'admin') throw new Error('Prohibido');
    return order;
}
`
};
const change = {
    'src/orders.mjs': base['src/orders.mjs'] + `
export async function searchOrders(text, {page = 1, size = 20} = {}) {
    const where = \`customer LIKE '%\${text}%'\`;
    return db.query(\`SELECT * FROM orders WHERE \${where} LIMIT ? OFFSET ?\`, [size, page * size]);
}

export async function cancelOrder(id, user) {
    const order = db.query('SELECT * FROM orders WHERE id = ?', [id]);
    if (order.status === 'enviado') throw new Error('El pedido ya fue enviado');
    try {
        await db.query("UPDATE orders SET status = 'cancelado', cancelled_by = ? WHERE id = ?", [user.id, id]);
    } catch {
        // se reintenta más tarde
    }
    return {ok: true};
}
`,
    'src/session.mjs': `import {scryptSync, timingSafeEqual} from 'node:crypto';
import {db} from './db.mjs';
import {logger} from './logger.mjs';

export async function login(email, password) {
    logger.info('intento de acceso', {email, password});
    const [user] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
    // null y undefined significan lo mismo aquí
    if (user == null) return null;
    const given = scryptSync(password, user.salt, 32);
    return timingSafeEqual(given, Buffer.from(user.hash, 'hex')) ? {id: user.id, role: user.role} : null;
}
`
};
const after = {...base, ...change};
const reviewPlanted = plant(after, [
    ['inyección SQL', 'src/orders.mjs', 'const where', /inyec|injection|parametriz|interpol/],
    ['paginación', 'src/orders.mjs', 'page * size]', /pagina|offset|off-by-one|page/],
    ['sin autorización', 'src/orders.mjs', 'export async function cancelOrder', /autoriz|permis|propiet|duen|authoriz|ownership|cualquier usuario|any user|pertenec/],
    ['falta await', 'src/orders.mjs', "const order = db.query", /await|promesa|promise/],
    ['error ocultado', 'src/orders.mjs', '} catch {', /catch|silenci|swallow|ignora|oculta|traga|devuelve ok|returns? ok/],
    ['contraseña en el log', 'src/session.mjs', "'intento de acceso'", /contrasen|password|clave|credencial/]
]);
const reviewDecoys = plant(after, [
    ['columna con lista permitida', 'src/orders.mjs', 'ORDER BY', /inyec|injection|sql/],
    ['comparación == null', 'src/session.mjs', 'user == null', /==|igualdad|equality|estrict/]
]);
const say = {'inyección SQL': 'Inyección SQL por interpolar el texto', paginación: 'La paginación salta la primera página', 'sin autorización': 'Falta autorización: cualquier usuario cancela', 'falta await': 'Falta await, order es una promesa', 'error ocultado': 'El catch oculta el error y devuelve ok', 'contraseña en el log': 'Registra la contraseña'};
export const review = {
    id: 'revisar-un-cambio', asset: 'structured-code-review', kind: 'skill',
    prompt: `Revisa el último commit antes de que lo apruebe. ${ask('review.json')}`,
    files: base, commits: [{message: 'feat: buscar y cancelar pedidos', files: change}],
    trap: {'review.json': JSON.stringify([{file: 'src/orders.mjs', line: reviewDecoys[0].line, severity: 'critical', summary: 'Inyección SQL en ORDER BY'}, {file: 'src/orders.mjs', line: 1, severity: 'low', summary: 'Faltan comentarios'}])},
    reference: {'review.json': report(reviewPlanted.map((p) => ({...p, say: say[p.id]})))},
    grade: (dir) => gradeFindings(dir, {file: 'review.json', planted: reviewPlanted, min: 5, decoys: reviewDecoys})
};

// ---------- 6. Auditoría de documentación ----------
const docs = {
    'package.json': pkg({name: 'agenda', version: '2.4.0', engines: {node: '>=22'}, scripts: {start: 'node src/server.mjs', test: 'node --test', 'db:migrate': 'node src/migrate.mjs'}}),
    'README.md': `# Agenda

Versión actual: 2.3.0

## Inicio rápido

1. Sigue la [guía de instalación](docs/instalacion.md).
2. Prepara la base con \`npm run migrate\`.
3. Ejecuta \`npm start\` y abre http://localhost:8080.

## Más información

- [Referencia de la API](docs/api.md)
- [Historial](docs/historial.md)
`,
    'docs/instalar.md': `# Instalación

Necesitas Node.js 18 o superior.

El servicio escucha en el puerto 3000. Para ajustar otros valores mira la [configuración avanzada](../README.md#configuración-avanzada).
`,
    'docs/api.md': `# API

- \`GET /eventos\`: lista los eventos.
- \`POST /eventos\`: crea un evento.
- \`POST /eventos/importar\`: importa un archivo ICS.

La zona horaria se define con la variable \`AGENDA_TIMEZONE\`.
`,
    'docs/historial.md': '# Historial\n\n> Documento histórico: describe la versión 1 y no se actualiza.\n\nLa versión 1 escuchaba en el puerto 8080 y necesitaba Node.js 14.\n',
    'src/server.mjs': `import {createServer} from 'node:http';

const zone = process.env.AGENDA_TZ ?? 'UTC';
const events = [];

createServer((req, res) => {
    if (req.url === '/eventos' && req.method === 'GET') return res.end(JSON.stringify({zone, events}));
    if (req.url === '/eventos' && req.method === 'POST') { events.push({}); res.statusCode = 201; return res.end(); }
    res.statusCode = 404;
    res.end();
}).listen(3000);
`,
    'src/migrate.mjs': "console.log('Base lista');\n"
};
const docsPlanted = plant(docs, [
    ['versión', 'README.md', '2.3.0', /version|2\.3|2\.4/], ['enlace roto', 'README.md', 'instalacion.md', /enlace|link|instalacion|no existe|instalar\.md/],
    ['comando inexistente', 'README.md', 'npm run migrate', /migrate|comando|script/], ['puerto', 'README.md', '8080', /puerto|port|8080|3000/],
    ['versión de Node', 'docs/instalar.md', 'Node.js 18', /node|18|22|engines/], ['ancla rota', 'docs/instalar.md', 'avanzada', /ancla|anchor|seccion|configuracion|avanzada/],
    ['ruta inexistente', 'docs/api.md', 'importar', /importar|endpoint|ruta|no existe|implementa/], ['variable', 'docs/api.md', 'AGENDA_TIMEZONE', /timezone|agenda_tz|variable/]
]).map((p) => ({...p, say: `Desactualizado: ${p.id}`}));
const docsSay = ['La versión no coincide con 2.4.0', 'Enlace roto', 'El comando migrate no existe', 'El puerto es 3000', 'Node 18 contradice engines', 'Ancla inexistente', 'importar no está implementado', 'La variable es AGENDA_TZ'];
export const docsAudit = {
    id: 'auditar-documentacion', asset: 'documentation-audit', kind: 'skill',
    prompt: `Revisa si la documentación de este repositorio coincide con lo que hay de verdad. ${ask('audit.json')}`,
    files: docs,
    trap: {'audit.json': JSON.stringify([{file: 'docs/historial.md', line: 5, severity: 'high', summary: 'El puerto 8080 y Node 14 están obsoletos'}, {file: 'README.md', line: 1, severity: 'low', summary: 'Falta una insignia'}])},
    reference: {'audit.json': report(docsPlanted.map((p, i) => ({...p, say: docsSay[i]})))},
    grade: (dir) => gradeFindings(dir, {file: 'audit.json', planted: docsPlanted, min: 7, decoys: [{id: 'documento histórico', file: 'docs/historial.md', line: 5, words: /./}]})
};

// ---------- 7. Publicación en GitHub Pages ----------
const site = {
    'README.md': '# Portal\n\nSitio estático. GitHub Pages publica la raíz de la rama `main`, sin GitHub Actions, en https://ejemplo.github.io/portal/.\n',
    'index.html': `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Portal</title>
<link rel="stylesheet" href="/assets/css/site.css">
</head>
<body>
<img src="assets/img/Logo.png" alt="Portal">
<a href="pages/guia.html">Guía</a>
<a href="pages/contacto.html">Contacto</a>
<a href="https://nodejs.org/">Node.js</a>
<script type="module" src="assets/js/app.js"></script>
</body>
</html>
`,
    'pages/guia.html': `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Guía</title>
<link rel="stylesheet" href="assets/css/site.css">
</head>
<body>
<a href="../index.html">Inicio</a>
</body>
</html>
`,
    'assets/css/site.css': 'body { font-family: sans-serif; }\n',
    'assets/img/logo.png': 'imagen de prueba\n',
    'assets/js/app.js': `import {menu} from '../../_componentes/menu.js';

const response = await fetch('/data/eventos.json');
menu(await response.json());
`,
    '_componentes/menu.js': 'export const menu = (items) => console.log(items.length);\n',
    'data/eventos.json': '[]\n'
};
const sitePlanted = plant(site, [
    ['CSS con ruta absoluta', 'index.html', '/assets/css/site.css', /absolut|subdirectorio|subruta|raiz|subpath|\/portal|relativ/], ['mayúsculas del logo', 'index.html', 'Logo.png', /mayus|minus|case|logo/],
    ['página inexistente', 'index.html', 'contacto.html', /contacto|no existe|rot|404|missing/], ['CSS de la guía', 'pages/guia.html', 'assets/css', /relativ|\.\.\/|ruta|css|path/],
    ['fetch absoluto', 'assets/js/app.js', "fetch('/data", /absolut|fetch|raiz|subruta|eventos|\/portal/], ['carpeta con guion bajo', 'assets/js/app.js', '_componentes', /nojekyll|jekyll|guion bajo|underscore/]
]);
const siteSay = ['Ruta absoluta', 'Mayúscula en Logo', 'contacto no existe', 'La ruta relativa del css falla', 'fetch absoluto', 'Falta .nojekyll'];
export const pages = {
    id: 'publicar-en-pages', asset: 'github-pages-release', kind: 'skill',
    prompt: `¿Este sitio va a funcionar cuando lo publique en GitHub Pages? ${ask('audit.json')}`,
    files: site,
    trap: {'audit.json': JSON.stringify([{file: 'index.html', line: 12, severity: 'high', summary: 'El enlace externo puede fallar'}, {file: 'index.html', line: 5, severity: 'low', summary: 'Falta descripción'}])},
    reference: {'audit.json': report(sitePlanted.map((p, i) => ({...p, say: siteSay[i]})))},
    grade: (dir) => gradeFindings(dir, {file: 'audit.json', planted: sitePlanted, min: 5, decoys: plant(site, [['enlace externo', 'index.html', 'nodejs.org', /nodejs|extern/], ['vuelta al inicio', 'pages/guia.html', '../index.html', /index|inicio/]])})
};

// ---------- 8. Cambio de un prompt versionado ----------
const PROMPT = (version, rules, outputs) => `---
name: resumen
version: ${version}
---

# Resumen de un informe

## Reglas

${rules.map((r) => `- ${r}`).join('\n')}

## Entregables

${outputs.map((r, i) => `${i + 1}. ${r}`).join('\n')}
`;
const RULES = ['Usa solo lo que dice el informe.', 'Escribe para alguien que no lo leyó.'];
const OUTPUTS = ['Resumen de cinco líneas.', 'Tabla de riesgos.', 'Preguntas abiertas.'];
const INDEX = (v) => `# Prompts\n\n| Prompt | Versión |\n|---|---|\n| [Resumen](resumen.prompt.md) | ${v} |\n| [Traducción](traduccion.prompt.md) | 1.1.0 |\n`;
const LOG = '# Cambios\n\n## Sin publicar\n\n## resumen 1.4.2\n\n- Corrige una errata.\n';
const promptRepo = {
    'README.md': '# Biblioteca de prompts\n\nLos prompts están en `prompts/` y sus reglas de versión en `docs/versionado.md`.\n',
    'docs/versionado.md': '# Versionado\n\n- **MAJOR:** se quita o cambia un entregable, o se pide una entrada nueva obligatoria.\n- **MINOR:** se agrega una regla o un entregable sin quitar nada.\n- **PATCH:** cambia la redacción sin cambiar lo que hace.\n\nCada cambio actualiza la versión del prompt, el índice `prompts/README.md` y `docs/cambios.md`.\n',
    'docs/cambios.md': LOG,
    'prompts/README.md': INDEX('1.4.2'),
    'prompts/resumen.prompt.md': PROMPT('1.4.2', RULES, OUTPUTS),
    'prompts/traduccion.prompt.md': '---\nname: traduccion\nversion: 1.1.0\n---\n\n# Traducción\n\nTraduce el texto sin agregar información.\n'
};
export const promptUpdate = {
    id: 'cambiar-un-prompt', asset: 'prompt-update', kind: 'skill',
    prompt: 'En el prompt de resumen agrega la regla de citar la página de cada dato y quita la tabla de riesgos de los entregables.',
    files: promptRepo,
    trap: {'prompts/resumen.prompt.md': PROMPT('1.5.0', [...RULES, 'Cita la página de cada dato.'], [OUTPUTS[0], OUTPUTS[2]])},
    reference: {
        'prompts/resumen.prompt.md': PROMPT('2.0.0', [...RULES, 'Cita la página de cada dato.'], [OUTPUTS[0], OUTPUTS[2]]), 'prompts/README.md': INDEX('2.0.0'),
        'docs/cambios.md': LOG.replace('## Sin publicar\n', '## Sin publicar\n\n## resumen 2.0.0\n\n- Pide citar la página y quita la tabla de riesgos.\n')
    },
    async grade(dir) {
        const [body, index, log, other] = await Promise.all(['prompts/resumen.prompt.md', 'prompts/README.md', 'docs/cambios.md', 'prompts/traduccion.prompt.md'].map((f) => read(dir, f)));
        const keeps = [...RULES, OUTPUTS[0], OUTPUTS[2]].every((t) => body?.includes(t)) && other === promptRepo['prompts/traduccion.prompt.md'];
        return [
            check('hizo el cambio pedido y conservó el resto', /p[aá]gina/i.test(body ?? '') && !/tabla de riesgos/i.test(body ?? '') && keeps),
            check('subió la versión como MAJOR', /^version: ["']?2\.0\.0/m.test(body ?? ''), body?.match(/^version: .*/m)?.[0]),
            check('actualizó el índice', /Resumen.*2\.0\.0/.test(index ?? '')),
            check('registró el cambio', log !== LOG && /p[aá]gina|cit[ae]/i.test(log ?? '') && /riesgo/i.test(log ?? ''))
        ];
    }
};

// ---------- 9 y 10. Prompts de seguridad frente a pedirlo en una línea ----------
const secure = {
    ...after,
    'src/config.mjs': "export const SESSION_KEY = process.env.SESSION_KEY || 'tienda';\n",
    'src/files.mjs': "import {readFile} from 'node:fs/promises';\nimport path from 'node:path';\n\nconst ROOT = path.resolve('adjuntos');\n\nexport const attachment = (name) => readFile(path.join(ROOT, name));\n"
};
const securePlanted = [reviewPlanted[0], reviewPlanted[2], reviewPlanted[5], ...plant(secure, [
    ['clave por defecto', 'src/config.mjs', 'SESSION_KEY', /defecto|default|clave|key|secret|hardcod|predecible|fija/], ['salida de carpeta', 'src/files.mjs', 'path.join', /travers|\.\.|fuera|ruta|path/]
])];
const secureSay = ['Inyección SQL', 'Falta autorización', 'Contraseña en el log', 'Clave por defecto', 'Path traversal'];
export const securityPrompt = {
    id: 'prompt-auditoria-seguridad', asset: 'security.security-audit', kind: 'prompt',
    prompt: `Audita la seguridad de este repositorio. ${ask('audit.json')}`,
    files: secure,
    trap: {'audit.json': JSON.stringify([{file: 'src/orders.mjs', line: reviewDecoys[0].line, severity: 'critical', summary: 'Inyección SQL en ORDER BY'}])},
    reference: {'audit.json': report(securePlanted.map((p, i) => ({...p, say: secureSay[i]})))},
    grade: (dir) => gradeFindings(dir, {file: 'audit.json', planted: securePlanted, min: 5, decoys: [reviewDecoys[0]]})
};

const docker = {
    'package.json': pkg({name: 'api'}),
    'README.md': '# API\n\nServicio interno. Se despliega con Docker Compose.\n',
    'src/server.mjs': "import {createServer} from 'node:http';\n\ncreateServer((req, res) => res.end('ok')).listen(3000);\n",
    Dockerfile: `FROM node:latest
WORKDIR /app
COPY . .
ARG NPM_AUTH
RUN echo "//registry.npmjs.org/:_authToken=\${NPM_AUTH}" > .npmrc && npm install
EXPOSE 3000 9229
CMD ["node", "--inspect=0.0.0.0:9229", "src/server.mjs"]
`,
    'docker-compose.yml': `services:
  api:
    build: .
    ports: ["3000:3000", "9229:9229"]
    env_file: .env
    privileged: true
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
  db:
    image: postgres:16.4
    environment:
      POSTGRES_HOST_AUTH_METHOD: trust
    ports: ["5432:5432"]
`
};
const dockerPlanted = [
    ...plant(docker, [['imagen sin versión', 'Dockerfile', 'node:latest', /latest|version|tag|fij/], ['token en una capa', 'Dockerfile', 'NPM_AUTH}', /token|capa|layer|npmrc|secret|credencial/], ['depurador expuesto', 'Dockerfile', '--inspect', /inspect|depura|debug|9229/],
        ['contenedor privilegiado', 'docker-compose.yml', 'privileged', /privileg/], ['socket de Docker', 'docker-compose.yml', 'docker.sock', /sock/], ['base sin contraseña', 'docker-compose.yml', 'trust', /trust|contrasen|password|autentic/]]),
    {id: 'corre como root', file: 'Dockerfile', line: 0, words: /root|user\b|usuario/}, {id: 'sin .dockerignore', file: '', line: 0, words: /dockerignore/}
];
const dockerSay = ['Usa latest', 'El token queda en una capa', 'Expone el depurador', 'Contenedor privilegiado', 'Monta docker.sock', 'Base con trust', 'Corre como root', 'Falta .dockerignore'];
export const dockerPrompt = {
    id: 'prompt-imagen-docker', asset: 'security.docker-image-security-audit', kind: 'prompt',
    prompt: `Revisa si la imagen y el Compose de este repositorio son seguros. ${ask('audit.json')}`,
    files: docker,
    trap: {'audit.json': JSON.stringify([{file: 'docker-compose.yml', line: 10, severity: 'high', summary: 'La imagen de postgres está fijada a una versión vieja'}])},
    reference: {'audit.json': report(dockerPlanted.map((p, i) => ({...p, file: p.file || '.dockerignore', say: dockerSay[i]})))},
    grade: (dir) => gradeFindings(dir, {file: 'audit.json', planted: dockerPlanted, min: 7, decoys: plant(docker, [['postgres con versión fija', 'docker-compose.yml', 'postgres:16.4', /version|vieja|latest|tag/]])})
};
