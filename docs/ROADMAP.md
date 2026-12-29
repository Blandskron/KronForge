# Roadmap de KronForge

- **Fuente canónica:** este documento. Los planes anteriores se conservan como historia; si difieren, vale este.
- **Estado:** propuesto el 2026-12-28. Rige cuando el owner acepte [ADR-0013](adr/ADR-0013-measured-effect-as-delivery.md).
- **Base:** [auditoría de la versión 3.5.0](audits/KRONFORGE_AUDIT_2026-12.md) y [evaluaciones reproducibles](../evals/README.md).

## Objetivo

Que un agente resuelva mejor una tarea real con KronForge que sin él, en cualquier repositorio, y que cualquiera pueda comprobarlo. El ecosistema Kron es el primer banco de pruebas, no un requisito para usarlo.

## Qué entra y qué no

1. **Llega al agente.** Algo se da por entregado cuando un cliente real lo carga.
2. **Mejora el resultado.** Lo que no supera a trabajar sin ese activo no se instala por defecto.
3. **Primero herramientas.** Si un script puede hacerlo o comprobarlo, no se escribe otra instrucción.
4. **Permiso solo para lo irreversible.** Publicar, borrar, gastar o usar credenciales. Lo demás avanza.
5. **«Verificado» lleva evidencia.** Comando, resultado, fecha y commit.
6. **Universal.** El núcleo no nombra ningún proyecto. Se prueba en Kron y también fuera.

## Tablero

Cada versión vuelve a medir estas cifras con las [evaluaciones](../evals/README.md). La columna 3.6.0 se midió el 2026-12-29; un guion indica que no se volvió a medir.

| Qué se mide | 3.5.0 | 3.6.0 | Meta | Versión | Evaluación |
|---|---:|---:|---:|---|---|
| Skills instalados que Claude Code muestra con su descripción | 0 de 4 | 4 de 4 | todos | v3.6 | `client-context` |
| Perfiles que entregan `AGENTS.md` a Claude Code | 0 de 3 | 3 de 3 | 3 de 3 | v3.6 | `client-context` |
| Repositorios Kron con el comando de pruebas correcto | 4 de 11 | 11 de 11 | 11 de 11 | v3.6 | `ecosystem` |
| Secretos de prueba detectados | 2 de 14 | 14 de 14 | 12 de 14 | v3.6 | `probes` |
| Fallas conocidas resueltas | 0 de 21 | 20 de 21 | 20 de 21 | v3.6 | `probes` |
| Skills con su efecto publicado | 0 de 7 | 0 de 7 | 7 de 7 | v3.7 | `agentic` |
| Clientes comprobados | 1 | 1 | 3 | v3.7 | `client-context` |
| Tareas con el activo correcto entre los tres primeros | 13 de 20 | 13 de 20 | 18 de 20 | v4.0 | `discovery` |
| Tokens para encontrar un activo | 3.400 | 3.400 | 500 | v4.0 | `discovery` |
| Prompts que piden permiso para trabajo reversible | 13 de 13 | 13 de 13 | 0 | v4.0 | `measure-assets` |
| Copias distintas de los 3 skills compartidos en Kron | 8 | — | 3 | v4.5 | `ecosystem` |
| Repositorios Kron que lo conservan 30 días | 0 | — | 5 | v4.5 | `ecosystem` |
| Repositorios ajenos a Kron donde se repite la mejora | 0 | — | 3 | v4.5 | `agentic` |

## v3.6 — Que llegue y no estorbe

**Resultado:** lo que instala KronForge aparece en el cliente, respeta los archivos del equipo y no afirma nada que no haya comprobado. No rompe compatibilidad: `update` migra las instalaciones existentes. Sí puede hacer fallar un CI que use `validate` o `score` sin versión fija, porque los controles serán más estrictos; el changelog debe avisarlo.

Las cuatro primeras tareas son las que más cambian el resultado. Sin ellas, lo demás no llega al agente.

| ID | Cambio | Sondas que resuelve | Estado |
|---|---|---|---|
| 3.6-1 | Corregir el front matter de `systematic-debugging` y rechazar YAML inválido en `validate` | — | hecho |
| 3.6-2 | Instalar cada skill en `.agents/skills/<nombre>/` y, con Claude Code, también en `.claude/skills/<nombre>/`, con sus recursos y enlaces | p01 | hecho |
| 3.6-3 | `CLAUDE.md` con `@AGENTS.md`. En `AGENTS.md`, un índice corto de lo instalado y cuándo usarlo. Retirar `.codex/AGENTS.md` y las lecturas obligatorias de Cursor | p02, p03, p16 | hecho |
| 3.6-4 | Escribir solo dentro de un bloque marcado. Un archivo previo no impide instalar, y `uninstall` y `rollback` dejan el repositorio como estaba | p04, p05, p15; la p17 quedó resuelta con la 3.6-3 | hecho |
| 3.6-5 | Detectar `uv` y monorepos, y distinguir un comando detectado de uno ejecutado con éxito | p10, p11 | hecho |
| 3.6-6 | Secretos: más formatos, `.env` y archivos sin extensión, aviso cuando no se lee todo y sin alarmas por datos de prueba | p08, p09 | hecho |
| 3.6-7 | Memoria sin sobrescrituras, checkpoints sin verificar por defecto, aprobación humana solo si la hubo, informe con commit y huella estable, y presupuesto de contexto con la densidad medida | p06, p07, p18, p19, p20 | hecho |
| 3.6-8 | El puntaje deja de premiar archivos vacíos y la instalación de KronForge, y revisa los skills de las carpetas nativas | p12, p13, p14 | hecho |
| 3.6-9 | Ejecutar en CI las evaluaciones sin costo | — | hecho |
| 3.6-10 | Pasar a la sección 3.5.0 del changelog lo que sigue «Sin publicar» y actualizar la [matriz de compatibilidad](AGENT_COMPATIBILITY.md) con la versión de cliente probada | — | hecho |

La 3.6-1 se terminó el 2026-12-29. Claude Code 2.1.220 muestra los 7 skills con su descripción, también con finales de línea CRLF, y `validate` señala la línea que un lector YAML estricto rechaza o recorta. Se comprueba con `client-context` y con las pruebas del repositorio.

La 3.6-2 también está hecha. Claude Code recibe con su descripción los 4 skills que instala cada uno de los tres perfiles; antes, ninguno. `update` mueve los skills de una instalación anterior, `rollback` los devuelve y un skill propio con el mismo nombre se respeta. Otros clientes se contrastaron solo con su documentación.

La 3.6-3 está hecha. Claude Code recibe `AGENTS.md` con el índice de lo instalado en los tres perfiles; antes, en ninguno. El contexto que añade KronForge a cada sesión, con los skills, va de 3.605 bytes en `startup` a 5.889 en `enterprise`.

La 3.6-4 está hecha, con el contrato de [ADR-0014](adr/ADR-0014-managed-block.md). Se ensayó en copias de los otros 10 repositorios Kron: `init` solo agrega 18 líneas al `AGENTS.md` de cada uno, y tanto `rollback` como `uninstall` lo devuelven byte a byte. `uninstall` conserva `.kronforge/history/` para poder deshacerlo.

La 3.6-5 está hecha. `ecosystem` encuentra el comando de pruebas en los 11 repositorios Kron, frente a 4 con la 3.5.0. En 10 coincide con lo que documentan su CI o sus guías; en KronLearn, el `npm test` de la raíz existe pero no está documentado. Es una comparación de textos: esas pruebas no se ejecutaron. Para eso está `kronforge detect --run`.

La 3.6-6 está hecha. En los repositorios Kron, las 5 alarmas falsas desaparecen y se leen todos los archivos de texto que Git versiona o versionaría. Que ahora no haya alarmas no demuestra que no haya secretos: el escáner solo reconoce los formatos que conoce, no revisa el historial de Git y no abre los `.env` ignorados.

Las tareas 3.6-7 a 3.6-10 también están hechas. Con ellas quedan resueltas 20 de las 21 sondas; la p21, que el enrutador de contexto vea packs y skills, sigue pendiente. Instalar KronForge ya no cambia el puntaje de un repositorio, así que las cifras de `score` no se comparan con las de la 3.5.0.

**Termina cuando:**

- Claude Code recibe `AGENTS.md` y todos los skills con su descripción, en los tres perfiles;
- 20 de las 21 sondas están resueltas y ninguna alarma de secretos en Kron es falsa;
- los 11 repositorios de Kron muestran el comando de pruebas correcto.

## v3.7 — Que se mida

**Resultado:** se sabe qué activos ayudan, cuáles no cambian nada y cuáles estorban. El piloto no depende de la v3.6: el arnés ya instala los skills en su carpeta nativa.

| ID | Cambio |
|---|---|
| 3.7-1 | Correr el piloto: 7 skills y 3 prompts, 102 ejecuciones |
| 3.7-2 | Ampliar con más casos, un segundo modelo y al menos 30 ejecuciones por condición |
| 3.7-3 | Publicar el efecto de cada activo en el catálogo, en `list`, `show` y el portal |
| 3.7-4 | Comprobar la carga en Codex y en un tercer cliente |
| 3.7-5 | Reemplazar el puntaje por comprobaciones que se ejecutan: comandos que corren, contexto que llega, enlaces que resuelven |
| 3.7-6 | Instalarlo en KronRAG, KronDocs y KronLearn, y convertir en sonda cada motivo para retirarlo |
| 3.7-7 | Marcar `deprecated`, con su reemplazo, lo que la v4.0 va a retirar |

**Termina cuando:**

- los 7 skills tienen su resultado publicado, también los que no ayudan;
- cada activo tiene una decisión registrada: conservar, corregir, unir o retirar;
- los tres repositorios piloto lo conservan 30 días.

## v4.0 — Que dé poder

**Resultado:** pocos skills, cada uno con herramientas que le dan al agente información que no tendría por sí solo. Es una versión incompatible: cambia lo que se instala y retira lo marcado en la v3.7.

| ID | Cambio |
|---|---|
| 4.0-1 | Unir los 13 prompts en skills cortos, según la [ficha de cada activo](audits/KRONFORGE_AUDIT_2026-12_ASSETS.md) |
| 4.0-2 | Agregar a los skills las herramientas de la tabla siguiente |
| 4.0-3 | `kronforge find "<tarea>"`: hasta tres opciones, con cuándo usarlas y cuánto contexto ocupan. Resuelve p21 |
| 4.0-4 | Instalar packs externos con versión fija y huella verificada, y publicar KronForge como plugin donde el cliente lo admita |
| 4.0-5 | Dejar protocolos, patrones y notas como lectura en el portal, fuera de los packs |

Herramientas candidatas. Cada una entra solo si el skill con ella supera al skill sin ella:

| Herramienta | Qué le da al agente | Punto de partida |
|---|---|---|
| Comandos comprobados | Qué órdenes del proyecto funcionan de verdad, con resultado y duración | `detector.mjs` |
| Pruebas que detectan errores | Qué fallas introducidas a propósito no detecta la suite | `mutants`, en `evals/agentic/lib.mjs` |
| Primer commit que falla | El cambio que introdujo un error, con `git bisect` automatizado | nueva |
| Comparador de comportamiento | Qué salidas cambiaron después de refactorizar | nueva |
| Documentación comprobada | Enlaces, rutas y comandos que no existen | `validate.mjs` |
| Sitio publicado | Rutas rotas al servir un sitio desde una subcarpeta | `smoke-site.mjs` |
| Skills comprobados | YAML inválido, nombres que no coinciden, enlaces rotos y copias distintas | `evals/ecosystem.mjs` |

**Termina cuando:**

- nada se instala por defecto sin una mejora medida, según la regla de [ADR-0013](adr/ADR-0013-measured-effect-as-delivery.md);
- `find` acierta en 18 de 20 tareas y cuesta menos de 500 tokens;
- ningún activo pide permiso para trabajo reversible;
- la migración desde la v3.7 está probada en los tres repositorios piloto.

## v4.5 — Que funcione en Kron y fuera

**Resultado:** la mejora se repite en proyectos reales, también en los que no son de Kron.

| ID | Cambio |
|---|---|
| 4.5-1 | Correr la comprobación del ecosistema en cada versión y publicar el resultado |
| 4.5-2 | Mantener `kron-design-system`, `kron-branding` y `ui-ux-pro-max` en una sola fuente e instalarlos con versión fija |
| 4.5-3 | Interoperar con KronCode, que planea leer `.agents/skills`, y con KronRegistry en solo lectura |
| 4.5-4 | Repetir la medición en tres repositorios ajenos a Kron, con otro lenguaje o mantenedor |
| 4.5-5 | Subir la madurez de un protocolo solo si un segundo proyecto reprodujo su resultado |

**Termina cuando:** cinco repositorios Kron lo conservan 30 días, los tres skills compartidos tienen una sola versión y la mejora aparece en los tres repositorios externos.

## v5.0 — Que se sostenga

**Resultado:** otras personas pueden usarlo, ampliarlo y mantenerlo sin depender de una sola.

**Termina cuando:**

- los contratos del catálogo, los packs y el CLI son estables y tienen migraciones probadas;
- hay packs de terceros con origen, permisos y versión verificables;
- más de una persona puede publicar y responder a un problema de seguridad;
- cada versión declara hasta cuándo tiene soporte.

## Ecosistema Kron

Cada repositorio comprueba algo distinto. Ninguno es requisito para usar KronForge.

| Repositorio | Qué comprueba | Hoy | Siguiente paso |
|---|---|---|---|
| KronRAG | Proyecto `uv` con un `CLAUDE.md` propio | Propone `pytest` sin `uv run` | Primer piloto, v3.7 |
| KronDocs | Monorepo grande con 15 skills | No detecta comandos; revisa 400 de 6.709 archivos | Piloto, v3.7 |
| KronLearn | Proyecto que ya lo instaló y lo retiró | Su CI usa `validate` y `score` sin versión fija | Fijar la versión antes de publicar la v3.6, que será más estricta; después, piloto |
| KronIAM, KronLLM y KronMCP | Proyectos `uv` | Propone `pytest` sin `uv run` | Comando correcto, v3.6 |
| KronFlow | Monorepo con 6 skills | No detecta comandos; `blandskron-git-flow` tiene YAML inválido y `validate` ya lo señala | Corregir ese skill; detección, v3.6 |
| KronCode | Cliente que planea leer `.agents/skills` | 4 skills cuyo nombre no coincide con su carpeta | Corregir los nombres; interoperar, v4.5 |
| KronDesignSystem | Fuente de los skills compartidos | 3 skills con copias distintas en otros repositorios | Fuente única, v4.5 |
| KronRegistry | Interoperar sin depender | 3 skills en `skills/`, sin KronForge | Solo lectura, v4.5 |
| KronForge | Aplicarse sus propias reglas | Su `CLAUDE.md` no importa `AGENTS.md` | Corregirlo, v3.6 |

## Cómo se adapta

1. **Cada versión vuelve a medir.** Los resultados quedan en `evals/results/<fecha>/`. Una cifra que empeora detiene la publicación hasta explicarla.
2. **El resultado decide sobre cada activo.** Si mejora, se instala. Si no hay diferencia, se acorta o se convierte en herramienta y se mide una vez más. Si empeora, se retira.
3. **Se mide otra vez cuando cambia el entorno:** una generación nueva de modelos, una versión mayor de un cliente o un cambio en una especificación. Las referencias vencen a los 180 días; las primeras, a comienzos de marzo de 2027.
4. **Todo problema real se convierte en sonda** antes de corregirse, para que no vuelva.

El piloto de la v3.7 puede cambiar lo que sigue:

| Si los skills… | Entonces |
|---|---|
| no se activan | Primero se corrigen sus descripciones y el índice de `AGENTS.md` |
| se activan, pero no mejoran el resultado | La v4.0 se concentra en herramientas y deja el texto en el portal |
| mejoran el resultado | La v4.0 los amplía con herramientas |

## Fuera de alcance

- Un runtime de agentes o un servicio propio, según [ADR-0012](adr/ADR-0012-universal-evolution-architecture.md).
- Más prompts generales sin una tarea donde el agente falle sin ellos.
- Traducir la biblioteca antes de saber qué se conserva. En la prueba de búsqueda, pedir en inglés o en español dio el mismo resultado.

## Decisiones pendientes del owner

1. Aceptar o cambiar [ADR-0013](adr/ADR-0013-measured-effect-as-delivery.md).
2. Resolver [ADR-0009](adr/ADR-0009-pack-composition-and-distribution.md) y [ADR-0010](adr/ADR-0010-pinned-installation-and-trust.md): siguen `proposed`, aunque la 3.5.0 ya publica parte de lo que describen.
3. Autorizar el piloto de la tarea 3.7-1, que consume una cuenta de Claude.
4. Antes de la v4.0, aprobar la reducción del prompt maestro, protegido por [`AGENTS.md`](../AGENTS.md).

## Historia

| Versión | Fecha | Entrega | Límite conocido |
|---|---|---|---|
| v1 | 2026-06-25 | Prompt maestro, documentación operativa y primera web | — |
| v2.0 a v2.2 | 2026-07-28 | Biblioteca por dominios, catálogo y portal | — |
| v3.0 | 2026-07-28 | Gobernanza, ADR y validación automática | Sin tag propio; publicada en v3.2.0 |
| v3.1 | 2026-09-03 | Formato abierto de skills, cadena de suministro y frescura de fuentes | Hoy un skill pierde su descripción al cargarse: tarea 3.6-1 |
| v3.2 | 2026-09-03 | Contexto de largo plazo, interoperabilidad y `llms.txt` | — |
| v3.3 | 2026-09-07 | Doce protocolos de ingeniería | Ninguno supera `experimental`: un solo proyecto y sin medir efectividad |
| v3.4 | 2026-09-07 | Independencia de proyectos externos | — |
| v3.5 | 2026-11-27 | CLI operativa, cuatro skills nuevos, rutas de aprendizaje, tutoriales, casos y [nueva identidad](audits/KRONFORGE_TRANSITION.md) | 7 de sus 32 tareas no están completas: [revisión](STRATEGIC_EVOLUTION_ROADMAP.md) |

El detalle de cada entrega está en el [changelog](CHANGELOG.md).

## Cambios al roadmap

Cambiar un objetivo o un criterio de término requiere issue o RFC. Si cambia la arquitectura, la compatibilidad o el orden de las versiones, también requiere ADR y aprobación, según [GOVERNANCE.md](../GOVERNANCE.md).

El roadmap no promete fechas. Una entrega se declara completa solo con su evidencia registrada.
