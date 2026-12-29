# Auditoría de KronForge 3.5.0

- **Fecha:** 2026-12-28.
- **Alcance:** commit `ba55ea9`, los 77 activos y el prompt maestro, el CLI, los documentos con roadmap y los 11 repositorios del ecosistema Kron, estos últimos solo en lectura.
- **Reproducir:** [`evals/README.md`](../../evals/README.md). Los datos están en `evals/results/2026-12-28/`.
- **Anexo:** [ficha de cada activo](KRONFORGE_AUDIT_2026-12_ASSETS.md).
- **Plan que sale de aquí:** [roadmap](../ROADMAP.md) y [ADR-0013](../adr/ADR-0013-measured-effect-as-delivery.md).

## Conclusión

KronForge todavía no da a los agentes una ventaja comprobada, y en varios puntos los frena. La base técnica es buena; el problema está en tres lugares:

1. **Lo que instala casi no llega al agente.** En Claude Code 2.1.220, los perfiles `startup` y `opensource` no le entregan ningún contenido de KronForge al iniciar la sesión.
2. **Parte de lo que dice lo traba.** Los 13 prompts de dominio ordenan pedir aprobación para trabajo reversible y 5 prohíben ejecutar código.
3. **Mide presencia de archivos, no resultados.** Un repositorio con 8 bytes de contenido obtiene 100 de 100.

**Lo que falta medir es lo más importante:** si un agente trabaja mejor con KronForge que sin él. El arnés está listo y comprobado, pero de las 102 ejecuciones del piloto solo se hicieron tres de ensayo, que no permiten concluir nada. Hasta tener ese resultado, ninguna decisión sobre el contenido es definitiva.

## Qué se midió

| Medición | Resultado |
|---|---|
| Controles propios (`npm run quality`) | pasan: 61 pruebas y 193 rutas |
| Contenido que llega a Claude Code 2.1.220 | 0 de 3 perfiles entregan `AGENTS.md`; 0 de 4 skills visibles |
| Sondas sobre fallas sospechadas | 21 de 21 fallas confirmadas |
| Activo correcto para 20 tareas, buscando por metadatos | primero en 8; entre los tres primeros en 13 |
| Comando de pruebas correcto en el ecosistema | 4 de 11 repositorios |
| Secretos sintéticos detectados | 2 de 14 |
| Efecto en agentes, con y sin KronForge | **sin medir** |

Las sondas se escribieron a partir de fallas sospechadas al leer el código. Que se confirmen todas dice que esas fallas existen, no que todo KronForge falle.

## Hallazgos

### 1. No llega al agente

Se capturó la petición que Claude Code envía al modelo en cada instalación, con un servidor local en lugar de la API.

| Instalación | Bytes añadidos | ¿Llega `AGENTS.md`? | Skills con descripción |
|---|---:|---|---:|
| `init --profile startup` | 28 | no | 0 |
| `init --profile opensource` | 40 | no | 0 |
| `init --profile enterprise` | 705 | no; solo `CLAUDE.md` | 0 |
| `CLAUDE.md` con `@AGENTS.md` | 428 | sí | — |
| Los 7 skills en `.claude/skills/` | 2.247 | — | 7 |
| Los mismos, con finales de línea CRLF | 2.018 | — | 6 |

Los 28 y 40 bytes son nombres de archivo en el estado de Git. La medición cubre lo que el agente recibe al empezar: todavía puede abrir esos archivos si decide explorar, y el piloto registra cuántas veces lo hace.

- **Los skills se instalan donde nadie los busca.** Quedan como `.kronforge/packs/<pack>/<nombre>.SKILL.md`. Los clientes consultados buscan `<carpeta>/<nombre>/SKILL.md`: [Claude Code](https://code.claude.com/docs/en/skills) en `.claude/skills`; [Codex](https://learn.chatgpt.com/docs/build-skills), [Gemini CLI](https://geminicli.com/docs/cli/skills/), [Copilot](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills) y [OpenCode](https://opencode.ai/docs/skills/) también en `.agents/skills`.
- **El `CLAUDE.md` generado no importa `AGENTS.md`.** Lo menciona con un enlace, que el cliente no sigue. La [documentación actual](https://code.claude.com/docs/en/memory) dice que Claude Code lee `AGENTS.md` solo si no hay `CLAUDE.md`, así que en versiones nuevas el perfil `enterprise` seguiría sin entregarlo. El repositorio de KronForge tiene el mismo problema en su propio `CLAUDE.md`.
- **`systematic-debugging` pierde su descripción en Windows.** Tiene dos puntos sin comillas en el front matter y no es YAML válido. Claude Code lo repara si el archivo usa finales de línea LF, pero no con CRLF, lo habitual al clonar con Git para Windows: ahí muestra el título del documento y no dice cuándo usarlo. Un lector YAML estricto lo rechaza siempre, y `npm run validate` lo aprueba. Entró en la versión 3.5.0.
- **El adaptador de Codex escribe `.codex/AGENTS.md`.** Según la [documentación de Codex](https://learn.chatgpt.com/docs/agent-configuration/agents-md), ese archivo no está en el recorrido de búsqueda desde la raíz del proyecto. No se probó con el cliente.

### 2. Frena

- **Aprobaciones para todo.** Los 13 prompts de dominio piden permiso para cualquier cambio; el de pruebas unitarias se detiene antes de escribir la primera. El prompt maestro lo hace bien: reserva la aprobación para lo sensible.
- **Prohibiciones que impiden cumplir la tarea.** El prompt de rendimiento prohíbe ejecutar el código y también dar métricas sin medir.
- **Seguir las instrucciones rompe la instalación.** El `AGENTS.md` generado pide mantenerlo al día. Al editarlo, `update` e `install` se bloquean, y `--force` borra lo que agregó el equipo.
- **Un `CLAUDE.md` propio bloquea toda la instalación** del perfil `enterprise`.
- **Comandos equivocados.** En 4 repositorios con `uv` propone `pytest` en vez de `uv run pytest`, y en otros 3 no detecta pruebas.
- **El adaptador de Cursor ordena leer todos los packs antes de modificar.** Con `enterprise` son unos 65.000 tokens.

### 3. Da una seguridad que no existe

- **El puntaje se cumple con archivos vacíos.** Un skill de relleno también obtiene 100.
- **El escáner de secretos** detecta 2 de 14 y sus 5 alertas en el ecosistema son falsas: todas son datos de prueba. No lee `.env` y se detiene en 400 archivos sin avisar, algo que ocurre en 4 de los 11 repositorios.
- **Declara verificado lo que nadie verificó.** Las notas de memoria se guardan con `verified: true`, un checkpoint sin evidencia queda como `VERIFIED` y `learn promote --approve` registra una aprobación humana aunque lo ejecute un agente.
- **El catálogo marca `stable` en 73 de 77 activos** sin ninguna evaluación de efecto. Incluye los 12 protocolos, que se declaran `experimental` a sí mismos.
- **El presupuesto de contexto se queda corto.** Calcula 4 bytes por token; en este contenido son unos 2,35 con Claude Opus 5.6. Un presupuesto de 8.000 tokens gasta cerca de 13.600.

### 4. El contenido es más lectura que herramienta

- Son unos 164.000 tokens en 78 archivos. Ningún skill trae scripts y solo 4 activos incluyen un bloque ejecutable.
- 42 activos no se instalan con ningún perfil, y 12 de los que sí se instalan llegan con enlaces rotos.
- No hay una orden para buscar por tarea. Leer `llms.txt` cuesta unos 10.700 tokens.
- Buena parte es criterio general que un modelo actual probablemente ya tiene. Esto es una inferencia de la lectura: la confirma o la descarta el A/B.

### 5. El ecosistema muestra dónde está el valor

- Ningún repositorio lo tiene instalado. KronLearn instaló cuatro packs y los retiró 6 minutos después; el commit no explica por qué.
- Hay 40 skills propios en 5 repositorios. Por su nombre, la mayoría trata del propio proyecto, justo lo que un modelo no puede saber. 37 están en `.agents/skills`, que Claude Code 2.1.220 no lee.
- Tres skills compartidos ya tienen versiones distintas. `ui-ux-pro-max` está en 4 repositorios con 4 versiones.
- KronRAG ya usa la forma correcta de `CLAUDE.md`: una línea, `@AGENTS.md`.

KronForge ya sabe fijar archivos con SHA-256, actualizarlos y avisar si cambian. Aplicarlo a los skills compartidos resuelve un problema que el ecosistema tiene hoy.

## Lo que está bien y conviene conservar

- Cero dependencias, pruebas en tres sistemas operativos y publicación sin tokens guardados.
- Una sola fuente en Markdown, con catálogo, `skills/` y `llms.txt` generados y verificados.
- La costumbre de declarar lo que una entrega no demuestra.
- Los textos sobre confianza en skills, contexto y compactación, como material para personas.

## Qué dice la evidencia externa

| Fuente | Resultado | Consecuencia para KronForge |
|---|---|---|
| [Evaluación de AGENTS.md](https://arxiv.org/abs/2602.11988) (v3, 2026-09) | en general no mejoran la tasa de éxito y suben el costo más de 20% | instalar poco y solo lo que el agente no puede deducir |
| [SkillsBench](https://arxiv.org/abs/2602.12670) (v4, 2026-06) | con skills curados el éxito pasa de 33,9% a 50,5% | un buen skill sí ayuda |
| Misma fuente, v1 | en ingeniería de software la mejora es la menor, 4,5 puntos; 16 de 84 tareas empeoran | medir cada skill antes de recomendarlo |
| [Vercel](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals) (2026-01) | el skill no se usó en 56% de los casos; un índice breve en `AGENTS.md` llegó a 100% | decir en `AGENTS.md` qué hay y cuándo usarlo |
| [Guía de Agent Skills](https://agentskills.io/skill-creation/best-practices) | aportar lo que el agente no sabe y acompañarlo de scripts probados | pasar de texto a herramientas |
| [Snyk](https://snyk.io/blog/toxicskills-malicious-ai-agent-skills-clawhub/) (2026-02) | 13,4% de 3.984 skills públicos tiene una falla crítica | verificar origen y versión tiene valor real |

Vercel evaluó un solo framework y Snyk vende el escáner que usó. Son señales, no pruebas sobre KronForge.

## Roadmaps revisados

| Documento | Qué se encontró | Decisión |
|---|---|---|
| [`docs/ROADMAP.md`](../ROADMAP.md) | daba por pendiente la 3.5.0, publicada el 2026-11-27, y planificaba para v4.0 trabajo ya entregado en parte | reescrito como único roadmap |
| [`STRATEGIC_EVOLUTION_ROADMAP.md`](../STRATEGIC_EVOLUTION_ROADMAP.md) | 32 tareas `Completed`; 7 no tienen respaldo completo | histórico, con esos 7 estados corregidos |
| [`KRONFORGE_EVOLUTION_ROADMAP.md`](../KRONFORGE_EVOLUTION_ROADMAP.md) | ya se declara histórico | sin cambios |
| [`V3_IMPLEMENTATION_PLAN.md`](../V3_IMPLEMENTATION_PLAN.md), [`REPOSITORY_EVOLUTION.md`](../REPOSITORY_EVOLUTION.md) y [estrategia](../AI_ENGINEERING_FRAMEWORK_STRATEGY.md) | describen etapas anteriores | sin cambios |

También se corrigió el índice de ADR, que listaba tres decisiones dos veces y una con dos estados distintos. Queda un pendiente: el [changelog](../CHANGELOG.md) conserva en «Sin publicar» casi todo lo que salió en 3.5.0.

## Cómo completar la medición

Son 102 ejecuciones: 7 skills en cuatro condiciones y 3 prompts en dos, con tres repeticiones y un tope de gasto. Cada caso tiene una evaluación oculta en código que ya distingue la solución correcta de una superficial en los 10 casos.

```bash
claude auth login
node evals/agentic/run.mjs --model haiku --runs 3 --budget 10 --out evals/results/2026-12-28
```

Es un piloto. Con tres repeticiones se ve si un skill nunca se activa o si un prompt se detiene a pedir permiso, pero no alcanza para afirmar que un skill mejora el resultado. El [roadmap](../ROADMAP.md) fija esa segunda etapa.

Las hipótesis quedan escritas antes de correrlo y se refieren a la 3.5.0. Para comprobar la primera hay que agregar `--root <copia de la 3.5.0>`, porque la versión en desarrollo ya instala los skills en su carpeta nativa:

1. La instalación publicada no mejora el resultado frente a no usar KronForge.
2. Los mismos skills en su carpeta nativa se activan más y mejoran al menos en depuración y pruebas.
3. El prompt de pruebas unitarias termina menos veces que la petición de una línea, porque se detiene a pedir aprobación.

## Límites

- Se probó un solo cliente, en un solo equipo con Windows. Codex, Gemini CLI, Copilot y OpenCode se contrastaron con su documentación. La de Cursor no se pudo abrir, así que su ruta de skills queda por confirmar.
- Los bytes de la primera tabla se midieron dos veces. La primera versión del guion contaba la ruta de la carpeta temporal y heredaba el fin de línea de la copia de trabajo; las cifras son de la versión corregida.
- Las tareas de búsqueda, los casos y sus respuestas correctas los escribió quien hizo la auditoría.
- La equivalencia entre bytes y tokens sale de siete lecturas de esta sesión, con un rango de 2,2 a 2,5.
- De los activos que no son skills ni prompts se leyó el comienzo o la estructura, no el texto completo.
