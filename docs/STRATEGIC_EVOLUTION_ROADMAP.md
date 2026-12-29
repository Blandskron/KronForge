# KronForge — Strategic Evolution Roadmap (Ciclos 0–7)

- **Estado:** Histórico. Aprobado por el owner el 2026-11-27, cerrado con la publicación de `3.5.0` y [revisado el 2026-12-28](#revisión-del-2026-12-28). El plan vigente es el [roadmap](ROADMAP.md).
- **Base arquitectónica:** [ADR-0012](adr/ADR-0012-universal-evolution-architecture.md) y [FRAMEWORK_ARCHITECTURE.md](architecture/FRAMEWORK_ARCHITECTURE.md).
- **Regla de continuidad:** Este archivo fue el checkpoint de los Ciclos 0–7. Para retomar el trabajo, usa el [roadmap](ROADMAP.md).
- **Política de publicación:** Los ciclos son unidades de trabajo; no se publican versiones en npm ni tags públicos hasta el Go/No-Go del Ciclo 7.

## Estados permitidos

`Pending` · `In Progress` · `Blocked` · `In Review` · `Validated` · `Completed`

---

## Ciclo 0 — Research & Discovery

| ID | Tarea | Prioridad | Estado | Evidencia / Artefacto |
|---|---|---|---|---|
| `C0-T1` | Investigación competitiva (Spec Kit, BMAD, Superpowers, OpenSpec, Agent OS, NAEOS, **ECC `affaan-m/ECC`**, estándares abiertos) | P0 | `In Progress` | Matriz competitiva ampliada con ECC (`MIT`, `v2.2+`, `ecc-universal`) |
| `C0-T2` | Auditoría integral de KronForge `v3.4.3` y clasificación de capacidades A–I | P0 | `Completed` | Inventario verificado (66 activos, 18 dominios, `pack-store.mjs`) |
| `C0-T3` | Contraste de arquitectura objetivo y diseño de CLI/API zero-deps | P0 | `Completed` | [ADR-0012](adr/ADR-0012-universal-evolution-architecture.md) |
| `C0-T4` | Persistencia del roadmap maestro y decisiones en `docs/` | P0 | `Completed` | Este documento y [docs/adr/README.md](adr/README.md) |

---

## Ciclo 1 — Operational Foundation

- **Objetivo:** Dotar a KronForge de detección real de stack, perfiles de proyecto, packs selectivos de ingeniería, generador de contexto/adaptadores y ciclo de vida seguro (`init`, `detect`, `install`, `update`, `uninstall`, `rollback`, `doctor`) sin dependencias externas.
- **Dependencia:** Ciclo 0 aprobado.

| ID | Tarea | Prioridad | Dependencias | Estado | Criterios de aceptación |
|---|---|---|---|---|---|
| `C1-T1` | Stack & Repo Detector (`scripts/lib/detector.mjs`) | P0 | `C0-T4` | `Completed` | Detecta lenguajes, package managers, comandos reales, Git, CI, agentes existentes y recomienda perfil/packs sin inventar comandos. |
| `C1-T2` | Catálogo de Engineering Packs y Project Profiles (`scripts/lib/packs.mjs`) | P0 | `C1-T1` | `Completed` | Define perfiles (`startup`, `opensource`, `enterprise`) y packs (`agents-first`, `testing`, `security`, `gitflow`, `architecture`, `spec-driven`, `data-privacy`) referenciando activos canónicos existentes. |
| `C1-T3` | Instalador seguro con lock SHA-256, dry-run, conflictos y rollback (`scripts/lib/installer.mjs`) | P0 | `C1-T2` | `Completed` | Soporta `plan`, `apply`, `update`, `uninstall`, `rollback`, `doctor`; bloquea path traversal/symlinks; preserva archivos modificados localmente; es idempotente. |
| `C1-T4` | Context & Agent Adapter Generator (`scripts/lib/context-generator.mjs`) | P0 | `C1-T1`, `C1-T3` | `Completed` | Genera `AGENTS.md` con comandos detectados (sin pisar uno existente) y adaptadores delgados para Claude, Gemini, Copilot y Cursor. |
| `C1-T5` | Integración en CLI, API, tipos TS y pruebas multi-stack (`scripts/cli.mjs`, `scripts/api.mjs`, `scripts/api.d.ts`, `tests/operational-foundation.test.mjs`) | P0 | `C1-T1`..`C1-T4` | `Completed` | Comandos `detect`, `packs`, `init`, `install`, `update`, `uninstall`, `rollback`, `doctor` operativos; `npm run quality` en verde. |
| `C1-T6` | Auto-reparación segura (`kronforge repair`) y adaptador Codex (`.codex/AGENTS.md`) integrados tras análisis de ECC | P1 | `C1-T3`, `C1-T4` | `Completed` | Restaura archivos gestionados ausentes preservando deriva local (salvo `--force`) y proyecta adaptador delgado de Codex. |

---

## Ciclo 2 — Engineering Lifecycle

| ID | Tarea | Prioridad | Dependencias | Estado |
|---|---|---|---|---|
| `C2-T1` | Specification Engineering (Project Constitution, specs trazables, criterios de aceptación) | P0 | Ciclo 1 | `Completed` |
| `C2-T2` | Change Management Brownfield (`proposal → delta-spec → design → tasks → archive` + rollback) | P0 | `C2-T1` | `Completed` |
| `C2-T3` | Skills ejecutables `agentskills.io` (TDD, debugging sistemático, code review, refactoring, Git Flow, incidentes) | P0 | Ciclo 1 | `In Progress` |
| `C2-T4` | Agent Roles & Handoff Contracts alineados a `AFP-002`, `AFP-003`, `AFP-005` | P1 | `C2-T1` | `Completed` |

---

## Ciclo 3 — Context & Knowledge Engineering

| ID | Tarea | Prioridad | Dependencias | Estado |
|---|---|---|---|---|
| `C3-T1` | Context Discovery Engine (`index` de convenciones reales del repositorio) | P1 | Ciclo 1 | `Completed` |
| `C3-T2` | Project Memory Protocol & Template persistente entre sesiones | P1 | Ciclo 2 | `Completed` |
| `C3-T3` | Context Routing y compresión orientada a presupuesto de tokens | P1 | `C3-T1` | `In Progress` |
| `C3-T4` | Session Memory & Checkpoints CLI (`kronforge memory init\|save\|search\|checkpoint`) en Markdown canónico | P1 | `C3-T2` | `Completed` |
| `C3-T5` | Continuous Learning auditable en cuarentena (`kronforge learn record\|list\|promote --approve`, nunca auto-confiable) | P1 | `C3-T4`, `C4-T1` | `Completed` |

---

## Ciclo 4 — Governance, Security & Compliance Engineering

| ID | Tarea | Prioridad | Dependencias | Estado |
|---|---|---|---|---|
| `C4-T1` | Governance as Code Validator (`kronforge validate <dir>`) | P1 | Ciclo 1, Ciclo 2 | `Completed` |
| `C4-T2` | Compliance & Privacy Reference Pack (GDPR, Ley 21.719 Chile, OWASP, NIST AI RMF, ISO 27001/42001 — sin claims de certificación) | P1 | `C4-T1` | `Completed` |
| `C4-T3` | Supply Chain Verification para packs y skills externas | P1 | `C4-T1` | `In Progress` |
| `C4-T4` | Agent Config & MCP Shield (auditoría de `.claude/settings*.json`, `.mcp.json`, `hooks/hooks.json` contra permisos comodín, inyección y HTTP sin TLS) | P0 | `C4-T1` | `Completed` |

---

## Ciclo 5 — Engineering Assurance & Evidence Engine

| ID | Tarea | Prioridad | Dependencias | Estado |
|---|---|---|---|---|
| `C5-T1` | Universal Repository Score (`kronforge score <dir>` y `kronforge audit <dir>`) | P1 | Ciclo 1, Ciclo 4 | `Completed` |
| `C5-T2` | Evidence Engine (`AFP-004`) con veredictos verificables (`PASS/FAIL/NOT_RUN/STALE/NEEDS_REVIEW`) | P1 | `C5-T1` | `Completed` |
| `C5-T3` | Skill & Workflow Evaluations + Benchmarks reproducibles (`AFP-008`) | P2 | `C5-T2` | `In Progress` |

---

## Ciclo 6 — Ecosystem & Developer Experience

| ID | Tarea | Prioridad | Dependencias | Estado |
|---|---|---|---|---|
| `C6-T1` | Skill Builder & Pack Builder CLI (`skill new`, `pack build`, `pack verify`) | P2 | Ciclo 2, Ciclo 5 | `Completed` |
| `C6-T2` | Community Registry Contract & Governance | P2 | `C6-T1` | `Completed` |
| `C6-T3` | Static Engineering Dashboard en GitHub Pages (client-side JSON local, cero backend) | P2 | `C5-T1` | `Completed` |

---

## Ciclo 7 — Stabilization, External Validation & Release Readiness

| ID | Tarea | Prioridad | Dependencias | Estado |
|---|---|---|---|---|
| `C7-T1` | Matriz CI multi-OS (Windows, Linux, macOS) e instalaciones limpias desde `.tgz` | P0 | Ciclos 1–6 | `Completed` |
| `C7-T2` | Validación externa reproducible multi-stack (Greenfield y Brownfield) | P0 | `C7-T1` | `In Progress` |
| `C7-T3` | Auditoría final, re-evaluación competitiva, Changelog, Release Notes y Go/No-Go | P0 | `C7-T2` | `In Progress` |

---

## Revisión del 2026-12-28

La [auditoría de la versión 3.5.0](audits/KRONFORGE_AUDIT_2026-12.md) contrastó las 32 tareas con el repositorio. Siete estaban como `Completed` sin respaldo completo y pasaron a `In Progress`. Lo que falta sigue en el [roadmap](ROADMAP.md).

| Tarea | Qué falta | Dónde sigue |
|---|---|---|
| `C0-T1` | La matriz competitiva no está en el repositorio; solo se nombran los proyectos comparados | Sin tarea: no cambia lo que recibe un agente |
| `C2-T3` | No hay skill de Git Flow ni de incidentes. Las otras cuatro existen | 3.7-2: solo si se encuentra una tarea donde ayuden |
| `C3-T3` | Hay selección de archivos por presupuesto, pero no compresión | 4.0-3 |
| `C4-T3` | `pack verify` comprueba huellas, pero ningún comando instala un pack externo | 4.0-4 |
| `C5-T3` | La evaluación de skills revisa la forma del archivo; no había benchmark de efecto | 3.7-1 y 3.7-2 |
| `C7-T2` | La validación externa usa un repositorio sintético, no uno real | 3.7-6 y 4.5-4 |
| `C7-T3` | No hay registro de la re-evaluación competitiva | Sin tarea: igual que `C0-T1` |
