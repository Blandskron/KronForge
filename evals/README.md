# Evaluaciones de KronForge

Responden tres preguntas: si KronForge llega al agente, si sus comandos hacen lo que dicen y si el agente trabaja mejor con él. No forman parte del paquete npm.

## Evaluaciones sin costo

Ninguna usa un modelo ni necesita cuenta. Se ejecutan desde la raíz del repositorio con Node 24 o superior.

| Guion | Qué responde | Tarda |
|---|---|---:|
| `measure-assets.mjs` | Cuánto ocupa cada activo y qué le exige o le prohíbe al agente | 1 s |
| `discovery.mjs` | Si se encuentra el activo correcto para 20 tareas, y cuánto contexto cuesta | 1 s |
| `ecosystem.mjs` | Qué tan útil es KronForge en cada repositorio Git de una carpeta, en solo lectura | 5 s |
| `probes.mjs` | Cuáles de las 21 fallas conocidas siguen presentes | 20 s |
| `client-context.mjs` | Qué recibe Claude Code de cada forma de instalar, con finales de línea LF y CRLF. Necesita `claude` instalado, sin sesión | 22 s |

```bash
node evals/measure-assets.mjs --out evals/results/<fecha>
node evals/discovery.mjs --out evals/results/<fecha>
node evals/probes.mjs --out evals/results/<fecha>
node evals/client-context.mjs --out evals/results/<fecha>
node evals/ecosystem.mjs --repos <carpeta> --out evals/results/<fecha>
```

El CI ejecuta en cada cambio `measure-assets`, `discovery`, `probes.mjs --check` y la autoprueba de `agentic`. Con `--check`, la orden falla si reaparece una falla corregida. `client-context` y `ecosystem` se ejecutan a mano, porque necesitan `claude` instalado o los otros repositorios.

Sin `--out` solo muestran el resultado. `probes.mjs --verbose` agrega lo observado en cada sonda. `client-context.mjs --root <carpeta>` mide otra copia de KronForge, por ejemplo la de una versión anterior.

## Efecto en agentes

`agentic/run.mjs` da a un agente la misma tarea con y sin KronForge y evalúa el resultado con código que el agente no ve.

```bash
node evals/agentic/run.mjs --selftest
node evals/agentic/run.mjs --model haiku --runs 3 --budget 10 --out evals/results/<fecha>
```

La primera orden no usa ningún modelo: comprueba que cada evaluador acepta la solución correcta y rechaza la superficial. La segunda necesita `claude` con sesión iniciada y consume tu cuenta.

| Se evalúan | Condiciones que se comparan |
|---|---|
| Los 7 skills | sin KronForge, como lo instala `init`, en la carpeta nativa del cliente y pidiéndolo por su nombre |
| 3 de los 13 prompts | la petición en una línea y el prompt de KronForge |

Son 102 ejecuciones con tres repeticiones. Mide esta copia de KronForge; con `--root <carpeta>`, otra versión. Otras opciones: `--cases`, `--arms`, `--concurrency`, `--max-run-usd`, `--max-usage` y `--trace <carpeta>`, que guarda la conversación completa de cada ejecución.

### Interrumpir y continuar

Cada ejecución se guarda al terminar en `agentic-<modelo>.jsonl`, y repetir la misma orden continúa donde quedó. El resumen se escribe en `agentic-<modelo>.json`.

- Una falla del servicio o un límite de uso se anota como `invalid`: no se evalúa, su costo cuenta y se repite al continuar.
- Si cambian la petición, el repositorio inicial, la evaluación o el contenido de KronForge, lo medido antes deja de contar y se mide de nuevo.

### Antes de ejecutarla

- **Ejecuta código en tu equipo.** El agente puede escribir archivos y correr Node, npm y Git en una carpeta temporal, con los permisos de tu usuario. No es un contenedor.
- **Envía datos al proveedor del modelo.** Solo repositorios inventados para la prueba, el contenido público de KronForge y lo que el cliente agrega siempre sobre el entorno.
- **Se detiene antes del tope de gasto.** Reserva lo que costó la ejecución más cara por cada una en curso; una más cara que todas las anteriores aún puede pasarlo un poco.
- **También se detiene cuando el plan llega al 90 % de uso**, si el cliente lo informa. Se cambia con `--max-usage`.

### Cuánto se puede concluir

La diferencia mínima que se distingue depende de cuántas ejecuciones hay por condición, con 95 % de confianza y 80 % de potencia:

| Ejecuciones por condición | Diferencia que se distingue |
|---:|---:|
| 3 | unos 75 puntos |
| 15 | unos 45 puntos |
| 30 | unos 35 puntos |
| 100 | unos 20 puntos |

Con tres repeticiones se ve si un skill nunca se activa o si un prompt se detiene a pedir permiso. No alcanza para afirmar que un skill mejora el resultado; la regla para eso está en [ADR-0013](../docs/adr/ADR-0013-measured-effect-as-delivery.md).

## Resultados

Cada carpeta de `results/` corresponde a una fecha y no se edita después. La primera es la línea base de la versión 3.5.0; su lectura está en la [auditoría](../docs/audits/KRONFORGE_AUDIT_2026-12.md).

Límites que valen para todas:

- Las tareas, los casos y las respuestas correctas los escribió quien hizo la auditoría.
- Las sondas buscan fallas ya sospechadas. Que todas se resuelvan no demuestra que no haya otras.
- `client-context.mjs` describe solo la versión de Claude Code que está instalada.

## Agregar un caso

Los casos están en `agentic/cases-codigo.mjs` y `agentic/cases-revision.mjs`. Cada uno declara:

| Campo | Contenido |
|---|---|
| `id`, `kind`, `asset` | nombre, `skill` o `prompt`, y activo que evalúa |
| `files`, `commits` | repositorio inicial y, si hace falta, su historia |
| `prompt` | la petición, como la escribiría una persona |
| `trap` | una solución que parece correcta y no lo es |
| `reference` | una solución correcta |
| `grade` | comprobaciones sobre el resultado, nunca sobre el procedimiento |

El caso sirve cuando `--selftest` acepta `reference` y rechaza tanto el repositorio intacto como `trap`.
