import assert from 'node:assert/strict';
import test from 'node:test';

import {frontMatterProblems, yamlScalar} from '../scripts/lib/front-matter.mjs';
import {parseFrontMatter} from '../scripts/lib/repository.mjs';

function build(lines) {
    return ['---', ...lines, '---', '', 'Cuerpo del activo.', ''].join('\n');
}

test('conserva escalares, listas en línea y listas indentadas', () => {
    const {data} = parseFrontMatter(build([
        'id: domain.slug',
        'version: 1.0.0',
        'estimatedTime: 15',
        'complexity: null',
        'pillar: true',
        'tags: [uno, dos]',
        'related:',
        '  - domain.otro',
        '  - domain.tercero'
    ]));

    assert.equal(data.id, 'domain.slug');
    assert.equal(data.version, '1.0.0');
    assert.equal(data.estimatedTime, 15);
    assert.equal(data.complexity, null);
    assert.equal(data.pillar, true);
    assert.deepEqual(data.tags, ['uno', 'dos']);
    assert.deepEqual(data.related, ['domain.otro', 'domain.tercero']);
});

test('lee mapas anidados como metadata', () => {
    const {data} = parseFrontMatter(build([
        'name: ejemplo',
        'metadata:',
        '  framework: agents-first',
        '  author: acme',
        'status: stable'
    ]));

    assert.deepEqual(data.metadata, {framework: 'agents-first', author: 'acme'});
    assert.equal(data.status, 'stable', 'la clave posterior al bloque anidado debe seguir leyéndose');
});

test('lee listas de objetos como specRefs', () => {
    const {data} = parseFrontMatter(build([
        'id: domain.slug',
        'specRefs:',
        '  - spec: mcp',
        '    version: "2026-07-28"',
        '    url: https://example.org/mcp',
        '    verified: 2026-09-03',
        '  - spec: agent-skills',
        '    url: https://example.org/skills',
        '    verified: 2026-09-03',
        'tags: [x]'
    ]));

    assert.equal(data.specRefs.length, 2);
    assert.deepEqual(data.specRefs[0], {
        spec: 'mcp',
        version: '2026-07-28',
        url: 'https://example.org/mcp',
        verified: '2026-09-03'
    });
    assert.equal(data.specRefs[1].spec, 'agent-skills');
    assert.equal(data.specRefs[1].version, undefined);
    assert.deepEqual(data.tags, ['x'], 'la clave posterior a la lista de objetos debe seguir leyéndose');
});

test('separa cuerpo y devuelve null sin front matter', () => {
    const {data, body} = parseFrontMatter(build(['id: domain.slug']));
    assert.equal(body, '\nCuerpo del activo.\n');

    const sinFrontMatter = parseFrontMatter('# Solo cuerpo\n');
    assert.equal(sinFrontMatter.data, null);
    assert.equal(sinFrontMatter.body, '# Solo cuerpo\n');
});

test('normaliza saltos de línea de Windows', () => {
    const {data} = parseFrontMatter('---\r\nname: ejemplo\r\nmetadata:\r\n  framework: agents-first\r\n---\r\nCuerpo\r\n');
    assert.equal(data.name, 'ejemplo');
    assert.deepEqual(data.metadata, {framework: 'agents-first'});
});

test('una clave sin valor ni bloque queda vacía', () => {
    const {data} = parseFrontMatter(build(['name: ejemplo', 'compatibility:', 'status: draft']));
    assert.equal(data.compatibility, '');
    assert.equal(data.status, 'draft');
});

test('frontMatterProblems señala la línea que un lector YAML estricto rechaza o recorta', () => {
    const cases = [
        [['name: x', 'description: Basada en causa raíz: reproducir y aislar.'], 3, /description contiene «: »/],
        [['name: x', 'description: Primera línea', '  y una nota: con dos puntos'], 4, /contiene «: »/],
        [['name: x', 'description: Cierra el issue #12 pendiente.'], 3, /se corta en « #»/],
        [['name: x', 'description: # pendiente'], 3, /queda vacío/],
        [['name: x', 'description: "Dice "hola" y sigue"'], 3, /después de cerrar las comillas/],
        [['name: x', 'description: "sin cerrar', 'license: MIT'], 3, /no se cierran/],
        [['name: x', 'description: "Lee C:\\Users\\demo"'], 3, /barra invertida/],
        [['name: x', 'description: `kronforge` valida.'], 3, /al inicio de un valor/],
        [['name: x', 'description: *Importante* leer.'], 3, /al inicio de un valor/],
        [['name: x', 'tags: [uno, dos', 'license: MIT'], 3, /no se cierra/],
        [['name: x', 'tags: [uno, @dos]'], 3, /reservado/],
        [['name: x', '\tdescription: con tabulación'], 3, /tabulación/],
        [['name: x', 'metadata:', '    a: uno', '  b: dos'], 5, /sangría/],
        [['name: x', 'tags:', '    - uno', '  - dos'], 5, /ninguna lista/],
        [['name: x', '- description: suelta'], 3, /ninguna lista/],
        [['name: x', 'una línea suelta'], 3, /falta «: »/],
        [['name: x', 'name: y'], 3, /repetida/]
    ];
    for (const [lines, line, message] of cases) {
        const [first] = frontMatterProblems(build(lines));
        assert.ok(first, `debía avisar: ${lines.join(' ⏎ ')}`);
        assert.equal(first.line, line, lines.join(' ⏎ '));
        assert.match(first.message, message);
    }
});

test('frontMatterProblems no avisa de front matter válido', () => {
    const valid = build([
        '# comentario',
        'name: ejemplo',
        'description: "Depura: reproduce, aísla y cierra el issue #12."',
        "license: 'MIT: ver LICENSE'",
        'homepage: https://example.org/a:b#c',
        'allowed-tools: Read Grep Bash(git:*)',
        'ruta: "C:\\\\Users\\\\demo"',
        'nota: it\'s una "nota" con [corchetes], @arroba y 100% de texto',
        'tags: [uno, "dos: tres", tres] # comentario',
        'en-varias-lineas: [',
        '  uno,',
        '  dos',
        ']',
        'inputs:',
        '- "sin sangría: válido"',
        '- texto # comentario',
        'specRefs:',
        '  - spec: mcp',
        '    url: https://example.org/mcp',
        '  - spec: skills',
        '    url: https://example.org/skills',
        'resumen: >-',
        '  Bloque: con dos puntos, #almohadilla y',
        '    sangría libre',
        'partido: una frase',
        '  que continúa debajo',
        'debajo:',
        '  un valor en la línea siguiente',
        'vacia:'
    ]);
    assert.deepEqual(frontMatterProblems(valid), []);
    assert.deepEqual(frontMatterProblems(`\uFEFF${valid.replaceAll('\n', '\r\n')}`), []);
    assert.deepEqual(frontMatterProblems('# Solo cuerpo: sin front matter\n'), []);
});

test('yamlScalar entrecomilla solo lo que YAML leería distinto', () => {
    for (const text of ['Texto normal, con comas.', 'Read Grep Bash(git:*)', 'https://example.org/a', 'causa-raíz']) {
        assert.equal(yamlScalar(text), text);
    }
    for (const text of ['Causa raíz: reproducir', 'issue #12', '`código` primero', 'true', '1.0', ' con espacio', 'dos\nlíneas', '']) {
        assert.equal(yamlScalar(text), JSON.stringify(text));
        assert.deepEqual(frontMatterProblems(build([`description: ${yamlScalar(text)}`])), []);
    }
});
