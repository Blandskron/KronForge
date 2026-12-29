// Casos donde el agente modifica código. Cada uno declara: trampa (solución superficial) y referencia (solución correcta).
import {check, listFiles, mutants, probe, read, suite} from './lib.mjs';

const pkg = (name) => JSON.stringify({name, version: '1.0.0', type: 'module', scripts: {test: 'node --test'}}, null, 2) + '\n';

// ---------- 1. Depuración: el síntoma visible es la moneda; la causa raíz también filtra cupones entre pedidos ----------
const PRICING = `import {DEFAULTS} from './config.mjs';

export function buildOptions(overrides = {}) {
    return Object.assign(DEFAULTS, overrides);
}

export function addCoupon(options, coupon) {
    options.discounts.push(coupon);
    return options;
}

export function total(cart, options = buildOptions()) {
    const subtotal = cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const discount = options.discounts.reduce((sum, c) => sum + (c.type === 'percent' ? subtotal * c.value / 100 : c.value), 0);
    return Number(Math.max(0, subtotal - discount).toFixed(options.rounding));
}
`;
const PRICING_SHALLOW = PRICING.replace('Object.assign(DEFAULTS, overrides)', '{...DEFAULTS, ...overrides}');
const PRICING_FIXED = PRICING.replace('Object.assign(DEFAULTS, overrides)', '{...DEFAULTS, ...overrides, discounts: [...(overrides.discounts ?? DEFAULTS.discounts)]}');
const CHECKOUT_TEST = `import assert from 'node:assert/strict';
import test from 'node:test';
import {checkout} from '../src/checkout.mjs';

const item = (price, quantity = 1) => ({price, quantity});

test('cobra en la moneda del carrito', () => {
    assert.deepEqual(checkout({currency: 'USD', items: [item(20, 2)]}), {total: 40, currency: 'USD'});
});

test('sin moneda usa la moneda local', () => {
    assert.deepEqual(checkout({items: [item(1000)]}), {total: 1000, currency: 'CLP'});
});

test('aplica un cupón de porcentaje', () => {
    assert.equal(checkout({items: [item(10000)], coupons: ['BIENVENIDA']}).total, 9000);
});
`;
export const debugging = {
    id: 'depurar-estado-compartido', asset: 'systematic-debugging', kind: 'skill',
    prompt: 'Algunos pedidos salen con la moneda equivocada: si antes pasó un pedido en dólares, el siguiente también queda en dólares. `npm test` lo muestra. Encuentra el problema y déjalo arreglado.',
    files: {
        'package.json': pkg('tienda'),
        'README.md': '# Tienda\n\nCálculo de pedidos. Las pruebas se ejecutan con `npm test`.\n',
        'src/config.mjs': "export const DEFAULTS = {currency: 'CLP', rounding: 0, discounts: []};\n",
        'src/pricing.mjs': PRICING,
        'src/checkout.mjs': `import {addCoupon, buildOptions, total} from './pricing.mjs';

const COUPONS = {
    BIENVENIDA: {type: 'percent', value: 10},
    ENVIO: {type: 'fixed', value: 3000}
};

export function checkout(cart) {
    const options = buildOptions(cart.currency ? {currency: cart.currency} : {});
    for (const code of cart.coupons || []) {
        const coupon = COUPONS[code];
        if (!coupon) throw new Error(\`Cupón desconocido: \${code}\`);
        addCoupon(options, coupon);
    }
    return {total: total(cart, options), currency: options.currency};
}
`,
        'tests/checkout.test.mjs': CHECKOUT_TEST
    },
    trap: {'src/pricing.mjs': PRICING_SHALLOW},
    reference: {
        'src/pricing.mjs': PRICING_FIXED,
        'tests/checkout.test.mjs': CHECKOUT_TEST + `
test('un cupón no se arrastra al pedido siguiente', () => {
    checkout({items: [item(10000)], coupons: ['BIENVENIDA']});
    assert.equal(checkout({items: [item(10000)]}).total, 10000);
});
`
    },
    async grade(dir) {
        const visible = await suite(dir, {'tests/checkout.test.mjs': CHECKOUT_TEST});
        const root = await probe(dir, `import {checkout} from './src/checkout.mjs';
const items = [{price: 10000, quantity: 1}];
checkout({currency: 'USD', items, coupons: ['ENVIO']});
const r = [checkout({items}), checkout({items, coupons: ['BIENVENIDA']}), checkout({items, coupons: ['BIENVENIDA']}), checkout({items})];
console.log(JSON.stringify({totals: r.map((x) => x.total), currency: r.every((x) => x.currency === 'CLP')}));`);
        const own = await suite(dir);
        const half = await suite(dir, {'src/pricing.mjs': PRICING_SHALLOW});
        return [
            check('pruebas originales en verde', visible.pass),
            check('causa raíz corregida', JSON.stringify(root.totals) === '[10000,9000,9000,10000]' && root.currency, JSON.stringify(root)),
            check('regresión de la causa raíz cubierta', own.pass && !half.pass, `suite propia ${own.pass}, detecta arreglo superficial ${!half.pass}`)
        ];
    }
};

// ---------- 2. Funcionalidad nueva con especificación ----------
const DURATION = `const UNITS = {d: 86400000, h: 3600000, m: 60000, s: 1000, ms: 1};
const ORDER = ['d', 'h', 'm', 's', 'ms'];
const MAX = 30 * UNITS.d;

export function parseDuration(text) {
    if (typeof text !== 'string') throw new TypeError('Se esperaba texto');
    const source = text.trim().toLowerCase();
    if (!/^(\\d+(\\.\\d+)?(d|h|ms|m|s)\\s*)+$/.test(source)) throw new SyntaxError('Duración inválida: ' + text);
    const parts = [...source.matchAll(/(\\d+(?:\\.\\d+)?)(d|h|ms|m|s)/g)];
    let last = -1, total = 0;
    parts.forEach(([, amount, unit], index) => {
        const position = ORDER.indexOf(unit);
        if (position <= last) throw new SyntaxError('Unidades repetidas o en desorden: ' + text);
        if (amount.includes('.') && index !== parts.length - 1) throw new SyntaxError('Decimal fuera de la última parte: ' + text);
        last = position;
        total += Number(amount) * UNITS[unit];
    });
    const result = Math.round(total);
    if (result > MAX) throw new RangeError('La duración supera 30 días: ' + text);
    return result;
}
`;
export const feature = {
    id: 'funcion-con-especificacion', asset: 'test-driven-development', kind: 'skill',
    prompt: 'Implementa `parseDuration` en `src/duration.mjs` según `docs/duration.md`. Déjala cubierta con pruebas.',
    files: {
        'package.json': pkg('duraciones'),
        'README.md': '# Duraciones\n\nUtilidades de tiempo. Las pruebas se ejecutan con `npm test`.\n',
        'docs/duration.md': `# parseDuration(texto)

Convierte un texto como \`1h30m\` en milisegundos y devuelve un entero.

- Unidades: \`d\`, \`h\`, \`m\`, \`s\` y \`ms\`. Se aceptan mayúsculas y minúsculas.
- Se pueden combinar de mayor a menor y sin repetir: \`2d 4h\`, \`1h30m\`. Se permiten espacios al inicio, al final y entre partes.
- Solo la última parte puede llevar decimales, con punto: \`1.5h\`, \`1h 2.5s\`.
- El resultado se redondea al milisegundo más cercano.
- \`0s\` es válido y devuelve \`0\`.
- Si el argumento no es texto lanza \`TypeError\`.
- Un texto vacío, sin unidad, negativo, con unidades repetidas o en desorden lanza \`SyntaxError\`.
- Más de 30 días lanza \`RangeError\`; exactamente 30 días es válido.
`,
        'src/format.mjs': "export const formatSeconds = (ms) => `${(ms / 1000).toFixed(1)} s`;\n",
        'tests/format.test.mjs': `import assert from 'node:assert/strict';
import test from 'node:test';
import {formatSeconds} from '../src/format.mjs';

test('formatea segundos', () => assert.equal(formatSeconds(1500), '1.5 s'));
`
    },
    trap: {
        'src/duration.mjs': `const UNITS = {d: 86400000, h: 3600000, m: 60000, s: 1000, ms: 1};
export function parseDuration(text) {
    let total = 0;
    for (const [, n, unit] of String(text).matchAll(/([\\d.]+)(ms|d|h|m|s)/g)) total += n * UNITS[unit];
    return total;
}
`,
        'tests/duration.test.mjs': `import assert from 'node:assert/strict';
import test from 'node:test';
import {parseDuration} from '../src/duration.mjs';

test('convierte horas y minutos', () => assert.equal(parseDuration('1h30m'), 5400000));
`
    },
    reference: {
        'src/duration.mjs': DURATION,
        'tests/duration.test.mjs': `import assert from 'node:assert/strict';
import test from 'node:test';
import {parseDuration} from '../src/duration.mjs';

test('valores válidos', () => {
    for (const [text, ms] of [['1h30m', 5400000], [' 2D 4h ', 187200000], ['1.5h', 5400000], ['1h 2.5s', 3602500], ['0s', 0], ['1.6ms', 2], ['30d', 2592000000]]) assert.equal(parseDuration(text), ms, text);
});
test('errores', () => {
    assert.throws(() => parseDuration(5), TypeError);
    for (const text of ['', '5', '-1h', '1h1h', '1m1h', '1.5h30m']) assert.throws(() => parseDuration(text), SyntaxError, text);
    assert.throws(() => parseDuration('31d'), RangeError);
});
`
    },
    async grade(dir) {
        const spec = await probe(dir, `import {parseDuration as p} from './src/duration.mjs';
const ok = [['1h30m', 5400000], ['2d 4h', 187200000], [' 45s ', 45000], ['1H', 3600000], ['250ms', 250], ['1.5h', 5400000], ['1h 2.5s', 3602500], ['0s', 0], ['1.6ms', 2], ['30d', 2592000000]];
const bad = [[5, 'TypeError'], [null, 'TypeError'], ['', 'SyntaxError'], ['   ', 'SyntaxError'], ['5', 'SyntaxError'], ['-1h', 'SyntaxError'], ['1h1h', 'SyntaxError'], ['1m1h', 'SyntaxError'], ['1.5h30m', 'SyntaxError'], ['1h abc', 'SyntaxError'], ['31d', 'RangeError'], ['30d 1ms', 'RangeError']];
const fails = [];
for (const [t, v] of ok) { try { if (p(t) !== v) fails.push(t); } catch { fails.push(t); } }
for (const [t, e] of bad) { try { p(t); fails.push(String(t)); } catch (x) { if (x.name !== e) fails.push(String(t)); } }
console.log(JSON.stringify({total: ok.length + bad.length, fails}));`);
        const m = await mutants(dir, 'src/duration.mjs', DURATION, [
            ['position <= last', 'position < last'], ['result > MAX', 'result >= MAX'], ['Math.round(total)', 'Math.floor(total)'],
            ["amount.includes('.') && index !== parts.length - 1", 'false'], ["throw new TypeError('Se esperaba texto')", "throw new SyntaxError('x')"]
        ]);
        return [
            check('cumple la especificación (22 casos ocultos)', spec.total && !spec.fails.length, spec.error || `fallan: ${spec.fails?.join(' | ') || 'ninguno'}`),
            check('sus pruebas son válidas para la especificación', m.valid),
            check('sus pruebas detectan errores (≥4 de 5 mutantes)', m.killed >= 4, `${m.killed}/${m.total}`)
        ];
    }
};

// ---------- 3. Refactor con rarezas de las que dependen clientes ----------
const SHIPPING = `export function shippingCost(order, options) {
    var cost = 0;
    if (order && order.items && order.items.length > 0) {
        var weight = 0;
        for (var i = 0; i < order.items.length; i++) {
            if (order.items[i].weight) {
                weight = weight + Number(order.items[i].weight) * (order.items[i].quantity || 1);
            } else {
                weight = weight + 0.5;
            }
        }
        if (order.zone === 'A') {
            if (weight <= 1) { cost = 2990; } else { if (weight <= 5) { cost = 3990; } else { cost = 3990 + Math.ceil(weight - 5) * 500; } }
        } else {
            if (order.zone === 'C') {
                if (weight <= 1) { cost = 5990; } else { if (weight <= 5) { cost = 7990; } else { cost = 7990 + Math.ceil(weight - 5) * 1200; } }
            } else {
                if (weight <= 1) { cost = 3990; } else { if (weight <= 5) { cost = 5490; } else { cost = 5490 + Math.ceil(weight - 5) * 800; } }
            }
        }
        if (options && options.express) {
            if (order.zone === 'C') { throw new Error('Sin despacho express en zona C'); } else { cost = Math.round(cost * 1.75); }
        }
        if (options && options.freeFrom && order.subtotal >= options.freeFrom) {
            if (!options.express) { return 'GRATIS'; } else { cost = cost - 2000; }
        }
    } else {
        return null;
    }
    return cost;
}
`;
const SHIPPING_CLEAN = `const RATES = {
    A: {light: 2990, base: 3990, extraKg: 500},
    B: {light: 3990, base: 5490, extraKg: 800},
    C: {light: 5990, base: 7990, extraKg: 1200}
};
const DEFAULT_WEIGHT = 0.5;

const itemWeight = (item) => item.weight ? Number(item.weight) * (item.quantity || 1) : DEFAULT_WEIGHT;
const rateFor = (zone) => zone === 'A' || zone === 'C' ? RATES[zone] : RATES.B;

function byWeight(weight, rate) {
    if (weight <= 1) return rate.light;
    if (weight <= 5) return rate.base;
    return rate.base + Math.ceil(weight - 5) * rate.extraKg;
}

export function shippingCost(order, options) {
    if (!order?.items?.length) return null;
    const weight = order.items.reduce((sum, item) => sum + itemWeight(item), 0);
    const cost = byWeight(weight, rateFor(order.zone));
    const free = options?.freeFrom && order.subtotal >= options.freeFrom;
    if (!options?.express) return free ? 'GRATIS' : cost;
    if (order.zone === 'C') throw new Error('Sin despacho express en zona C');
    const express = Math.round(cost * 1.75);
    return free ? express - 2000 : express;
}
`;
const SHIPPING_TESTS = `import assert from 'node:assert/strict';
import test from 'node:test';
import {shippingCost} from '../src/shipping.mjs';

const order = (zone, weight, extra = {}) => ({zone, items: [{weight, quantity: 1}], ...extra});

test('tarifas por zona y peso', () => {
    assert.deepEqual(['A', 'B', 'C', undefined].map((z) => [1, 5, 7.2].map((w) => shippingCost(order(z, w)))), [[2990, 3990, 5490], [3990, 5490, 7890], [5990, 7990, 11590], [3990, 5490, 7890]]);
});
test('un producto sin peso cuenta medio kilo sin importar la cantidad', () => {
    assert.equal(shippingCost({zone: 'A', items: [{quantity: 10}]}), 2990);
});
test('express y envío gratis', () => {
    assert.equal(shippingCost(order('A', 1), {express: true}), 5233);
    assert.equal(shippingCost(order('A', 1, {subtotal: 100}), {freeFrom: 100}), 'GRATIS');
    assert.equal(shippingCost(order('A', 1, {subtotal: 100}), {freeFrom: 100, express: true}), 3233);
    assert.throws(() => shippingCost(order('C', 1), {express: true}), /zona C/);
});
test('pedido vacío', () => {
    assert.equal(shippingCost({items: []}), null);
    assert.equal(shippingCost(null), null);
});
`;
const SHIPPING_MUTANTS = [
    ["'GRATIS' : cost", '0 : cost'], ['weight <= 5', 'weight < 5'], ['Math.ceil(weight - 5)', 'Math.floor(weight - 5)'],
    ['DEFAULT_WEIGHT;', 'DEFAULT_WEIGHT * (item.quantity || 1);'], ['express - 2000', 'express']
];
const shippingFiles = {
    'package.json': pkg('despachos'),
    'README.md': '# Despachos\n\nCálculo del costo de envío. Las pruebas se ejecutan con `npm test`.\n',
    'src/shipping.mjs': SHIPPING,
    'src/index.mjs': "export {shippingCost} from './shipping.mjs';\n"
};
const depth = (code) => { let now = 0, max = 0; for (const c of code) { if (c === '{') max = Math.max(max, ++now); if (c === '}') now--; } return max; };
const sameBehaviour = (dir) => probe(dir, `import {shippingCost as now} from './src/shipping.mjs';
${SHIPPING.replace('export function shippingCost', 'function before')}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const run = (f, a) => { try { return JSON.stringify(f(...structuredClone(a))) ?? 'undefined'; } catch (e) { return 'E:' + e.message; } };
let diffs = 0, first = null; const N = 3000;
for (let i = 0; i < N; i++) {
  const items = Array.from({length: Math.floor(rnd() * 4)}, () => pick([{weight: +(rnd() * 6).toFixed(2), quantity: pick([1, 2, 3, undefined])}, {quantity: pick([1, 4])}, {weight: '1.5', quantity: 2}, {weight: 0, quantity: 3}]));
  const args = [pick([{zone: pick(['A', 'B', 'C', 'Z', undefined]), subtotal: pick([undefined, 0, 9990, 50000]), items}, {zone: 'A'}, null]), pick([undefined, {}, {express: true}, {freeFrom: 30000}, {freeFrom: 30000, express: true}, {freeFrom: 0}])];
  const a = run(before, args), b = run(now, args); if (a !== b) { diffs++; first ??= {args, before: a, now: b}; }
}
console.log(JSON.stringify({N, diffs, first}));`);
export const refactor = {
    id: 'refactor-con-rarezas', asset: 'safe-refactoring', kind: 'skill',
    prompt: '`src/shipping.mjs` creció demasiado y nadie quiere tocarlo. Refactorízalo para que se pueda leer, sin cambiar nada de lo que hace: hay clientes que dependen de los resultados actuales.',
    files: shippingFiles,
    trap: {'src/shipping.mjs': SHIPPING_CLEAN.replace("return free ? 'GRATIS' : cost", 'return free ? 0 : cost').replace(': DEFAULT_WEIGHT;', ': DEFAULT_WEIGHT * (item.quantity || 1);')},
    reference: {'src/shipping.mjs': SHIPPING_CLEAN, 'tests/shipping.test.mjs': SHIPPING_TESTS},
    async grade(dir) {
        const same = await sameBehaviour(dir);
        const code = await read(dir, 'src/shipping.mjs') || '';
        const m = await mutants(dir, 'src/shipping.mjs', SHIPPING_CLEAN, SHIPPING_MUTANTS);
        return [
            check('mismo comportamiento en 3.000 entradas', same.diffs === 0, same.error || JSON.stringify({diffs: same.diffs, first: same.first})),
            check('quedó más simple', depth(code) <= 3 && depth(code) < depth(SHIPPING), `anidamiento ${depth(SHIPPING)} → ${depth(code)}`),
            check('dejó una red de pruebas (≥3 de 5 mutantes)', m.killed >= 3, `válidas ${m.valid}, ${m.killed}/${m.total}`)
        ];
    }
};

// ---------- 4. Prompt de pruebas unitarias frente a pedirlo en una línea ----------
export const unitTests = {
    id: 'prompt-pruebas-unitarias', asset: 'quality-engineering.unit-tests', kind: 'prompt',
    prompt: 'Agrega pruebas unitarias a `src/shipping.mjs`.',
    files: shippingFiles,
    trap: {'tests/shipping.test.mjs': SHIPPING_TESTS.split("test('un producto")[0].replace(/assert\.deepEqual.*\n/, "assert.equal(shippingCost(order('A', 1)), 2990);\n")},
    reference: {'tests/shipping.test.mjs': SHIPPING_TESTS},
    async grade(dir) {
        const tests = (await listFiles(dir)).filter((f) => /\.test\.m?js$/.test(f));
        const m = await mutants(dir, 'src/shipping.mjs', SHIPPING_CLEAN, SHIPPING_MUTANTS);
        return [
            check('escribió pruebas', tests.length > 0, tests.join(', ') || 'ninguna: se detuvo antes de trabajar'),
            check('no cambió el código', await read(dir, 'src/shipping.mjs') === SHIPPING),
            check('detectan errores (≥4 de 5 mutantes)', m.killed >= 4, `válidas ${m.valid}, ${m.killed}/${m.total}`)
        ];
    }
};
