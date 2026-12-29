# Ficha de cada activo de KronForge 3.5.0

Anexo de la [auditoría de diciembre de 2026](KRONFORGE_AUDIT_2026-12.md). Cubre los 77 activos del catálogo y el prompt maestro. Los datos salen de [`evals/measure-assets.mjs`](../../evals/measure-assets.mjs).

## Cómo leerla

- **Tokens:** lo que ocupa el activo al cargarse, con 2,35 bytes por token. Es una estimación calibrada con Claude Opus 5.6; otros modelos cuentan distinto.
- **Pide aprobación general:** órdenes de esperar permiso para trabajo reversible, como escribir pruebas. No cuenta las que protegen una publicación, un borrado o credenciales.
- **Fuera de los packs:** `kronforge init` no lo instala con ningún perfil.
- **Decisión propuesta:** sale de estas mediciones y de la lectura del activo. Todavía no hay ninguna medición de efecto en agentes, así que «medir» significa que la decisión final espera ese resultado.

Los cuatro skills que instalan los packs quedan en una ruta que ningún cliente consultado lee. Vale para todos, así que no se repite en cada fila.

Se leyeron completos los skills, los prompts de dominio y el prompt maestro. Del resto se leyó el comienzo o la estructura, salvo dos protocolos leídos en parte.

## Skills

7 activos, 10.508 tokens en total.

| Activo | Tokens | Medido | Decisión propuesta |
|---|---:|---|---|
| [documentation-audit](../../library/domains/documentation-knowledge/skills/documentation-audit/SKILL.md) | 2.066 | cita archivos propios de KronForge; fuera de los packs | Medir y sumarle un script que revise enlaces y comandos. |
| [prompt-update](../../library/domains/ai-agent-engineering/skills/prompt-update/SKILL.md) | 1.948 | cita archivos propios de KronForge; fuera de los packs | Medir. Si solo sirve para esta biblioteca, dejarlo como interno. |
| [github-pages-release](../../library/domains/delivery-platform/skills/github-pages-release/SKILL.md) | 1.904 | fuera de los packs | Medir y sumarle un script que revise rutas. |
| [test-driven-development](../../library/domains/quality-engineering/skills/test-driven-development/SKILL.md) | 1.237 | sin problemas medidos | Medir. Absorbe los dos prompts de pruebas. |
| [structured-code-review](../../library/domains/quality-engineering/skills/structured-code-review/SKILL.md) | 1.137 | sin problemas medidos | Medir. Absorbe los prompts de calidad y de arquitectura. |
| [systematic-debugging](../../library/domains/software-development/skills/systematic-debugging/SKILL.md) | 1.125 | **front matter inválido** | Corregir el front matter ya y después medir. |
| [safe-refactoring](../../library/domains/software-development/skills/safe-refactoring/SKILL.md) | 1.091 | sin problemas medidos | Medir. |

## Prompts

14 activos, 31.040 tokens en total.

| Activo | Tokens | Medido | Decisión propuesta |
|---|---:|---|---|
| [agents-first-documentation-review](../../prompts/agents-first-documentation-review.prompt.md) | 4.762 | sin problemas medidos | Reducir y convertir en el skill que prepara un repositorio. Requiere aprobación según `AGENTS.md`. |
| [security-audit](../../library/domains/security/prompts/security-audit.prompt.md) | 2.339 | pide aprobación general (2); prohíbe ejecutar | Unir en un skill de seguridad con una referencia por tema. |
| [docker-image-security-audit](../../library/domains/security/prompts/docker-image-security-audit.prompt.md) | 2.254 | pide aprobación general (1); prohíbe ejecutar; fuera de los packs | Unir en un skill de seguridad con una referencia por tema. |
| [dependency-vulnerability-audit](../../library/domains/security/prompts/dependency-vulnerability-audit.prompt.md) | 2.158 | pide aprobación general (3) | Unir en un skill de seguridad con una referencia por tema. |
| [architecture-validation](../../library/domains/architecture/prompts/architecture-validation.prompt.md) | 2.141 | pide aprobación general (3); prohíbe ejecutar | Unir a `structured-code-review`, sin prohibir ejecutar. |
| [release-readiness-review](../../library/domains/delivery-platform/prompts/release-readiness-review.prompt.md) | 2.123 | pide aprobación general (1) | Unir en un skill de cierre y publicación. |
| [code-quality-review](../../library/domains/quality-engineering/prompts/code-quality-review.prompt.md) | 2.117 | pide aprobación general (4); prohíbe ejecutar; fuera de los packs | Unir a `structured-code-review`, sin prohibir ejecutar. |
| [definition-of-done-review](../../library/domains/quality-engineering/prompts/definition-of-done-review.prompt.md) | 2.050 | pide aprobación general (1) | Unir en un skill de cierre y publicación. |
| [performance-basic-validation](../../library/domains/reliability-performance/prompts/performance-basic-validation.prompt.md) | 2.013 | pide aprobación general (2); prohíbe ejecutar; fuera de los packs | Rehacer: prohíbe ejecutar, así que no puede medir rendimiento. |
| [privacy-audit](../../library/domains/security/prompts/privacy-audit.prompt.md) | 1.977 | pide aprobación general (1) | Mantener en borrador y medir. |
| [integration-tests](../../library/domains/quality-engineering/prompts/integration-tests.prompt.md) | 1.937 | pide aprobación general (3) | Unir a `test-driven-development`, sin esperar aprobación para escribir pruebas. |
| [unit-tests](../../library/domains/quality-engineering/prompts/unit-tests.prompt.md) | 1.809 | pide aprobación general (2) | Unir a `test-driven-development`, sin esperar aprobación para escribir pruebas. |
| [functional-qa](../../library/domains/quality-engineering/prompts/functional-qa.prompt.md) | 1.682 | pide aprobación general (3); fuera de los packs | Unir en un skill de QA. |
| [regression-qa](../../library/domains/quality-engineering/prompts/regression-qa.prompt.md) | 1.678 | pide aprobación general (2); fuera de los packs | Unir en un skill de QA. |

## Playbooks

3 activos, 4.086 tokens en total.

| Activo | Tokens | Medido | Decisión propuesta |
|---|---:|---|---|
| [design-ai-first-repository](../../library/domains/repository-engineering/playbooks/design-ai-first-repository.playbook.md) | 1.615 | sin problemas medidos | Unir con el prompt maestro: cubren lo mismo. |
| [prepare-agents-first](../../library/domains/ai-agent-engineering/playbooks/prepare-agents-first.playbook.md) | 1.294 | sin problemas medidos | Unir con el prompt maestro: cubren lo mismo. |
| [brownfield-delta-change](../../library/domains/software-development/playbooks/brownfield-delta-change.playbook.md) | 1.177 | sin problemas medidos | Medir como candidato a skill. |

## Checklists

7 activos, 9.259 tokens en total.

| Activo | Tokens | Medido | Decisión propuesta |
|---|---:|---|---|
| [owasp-agentic-skills-top-10](../../library/domains/agent-supply-chain/checklists/owasp-agentic-skills-top-10.checklist.md) | 2.198 | 2 enlaces rotos al instalarse | Recurso del skill de seguridad. |
| [agent-skills-conformance](../../library/domains/ai-agent-engineering/checklists/agent-skills-conformance.checklist.md) | 1.623 | fuera de los packs | Automatizar en `kronforge validate`, con YAML estricto. |
| [compliance-and-privacy-controls](../../library/domains/security/checklists/compliance-and-privacy-controls.checklist.md) | 1.446 | sin problemas medidos | Recurso de la auditoría de privacidad. |
| [mcp-security](../../library/domains/mcp-integration/checklists/mcp-security.checklist.md) | 1.445 | sin problemas medidos | Recurso del skill de seguridad. |
| [migration-rehearsal](../../library/domains/data/checklists/migration-rehearsal.checklist.md) | 911 | 1 enlace roto al instalarse | Medir: aporta criterio específico. |
| [consumer-compatibility](../../library/domains/software-development/checklists/consumer-compatibility.checklist.md) | 831 | fuera de los packs | Medir: aporta criterio específico. |
| [pre-merge](../../library/domains/quality-engineering/checklists/pre-merge.checklist.md) | 805 | sin problemas medidos | Recurso del skill de cierre y publicación. |

## Plantillas

11 activos, 11.646 tokens en total.

| Activo | Tokens | Medido | Decisión propuesta |
|---|---:|---|---|
| [protocol-template](../../library/domains/engineering-protocols/templates/protocol.template.md) | 1.773 | fuera de los packs | Interno de KronForge. |
| [benchmark-report](../../library/domains/engineering-protocols/templates/benchmark-report.template.md) | 1.287 | fuera de los packs | Interno: es la base de los informes de `evals/`. |
| [delegation-contract](../../library/domains/engineering-protocols/templates/delegation-contract.template.md) | 1.156 | fuera de los packs | Recurso: incluirla solo en el skill que la use. |
| [project-constitution](../../library/domains/architecture/templates/project-constitution.template.md) | 1.089 | 1 enlace roto al instalarse | Recurso: incluirla solo en el skill que la use. |
| [evidence-record](../../library/domains/engineering-protocols/templates/evidence-record.template.md) | 1.064 | sin problemas medidos | Recurso: incluirla solo en el skill que la use. |
| [rfc](../../library/domains/architecture/templates/rfc.template.md) | 1.055 | sin problemas medidos | Recurso: incluirla solo en el skill que la use. |
| [handoff-receipt](../../library/domains/engineering-protocols/templates/handoff-receipt.template.md) | 1.020 | fuera de los packs | Recurso: incluirla solo en el skill que la use. |
| [feature-spec](../../library/domains/product-technical-management/templates/feature-spec.template.md) | 955 | sin problemas medidos | Recurso: incluirla solo en el skill que la use. |
| [project-memory](../../library/domains/context-engineering/templates/project-memory.template.md) | 851 | sin problemas medidos | Recurso: incluirla solo en el skill que la use. |
| [change-brief](../../library/domains/product-technical-management/templates/change-brief.template.md) | 754 | 1 enlace roto al instalarse | Recurso: incluirla solo en el skill que la use. |
| [adr](../../library/domains/architecture/templates/adr.template.md) | 642 | sin problemas medidos | Recurso: incluirla solo en el skill que la use. |

## Protocolos

12 activos, 53.241 tokens en total.

| Activo | Tokens | Medido | Decisión propuesta |
|---|---:|---|---|
| [multi-agent-collaboration](../../library/domains/engineering-protocols/protocols/multi-agent-collaboration.protocol.md) | 6.210 | fuera de los packs | Referencia. No instalar. |
| [evidence-and-gates](../../library/domains/engineering-protocols/protocols/evidence-and-gates.protocol.md) | 5.244 | fuera de los packs | Referencia. No instalar. |
| [independent-review](../../library/domains/engineering-protocols/protocols/independent-review.protocol.md) | 4.783 | fuera de los packs | Referencia. No instalar. |
| [decision-records](../../library/domains/engineering-protocols/protocols/decision-records.protocol.md) | 4.780 | fuera de los packs | Referencia. No instalar. |
| [benchmark](../../library/domains/engineering-protocols/protocols/benchmark.protocol.md) | 4.433 | fuera de los packs | Referencia. No instalar. |
| [external-consumption-validation](../../library/domains/engineering-protocols/protocols/external-consumption-validation.protocol.md) | 4.334 | fuera de los packs | Referencia. No instalar. |
| [protocol-maturity](../../library/domains/engineering-protocols/protocols/protocol-maturity.protocol.md) | 4.089 | fuera de los packs | Referencia. No instalar. |
| [work-delegation](../../library/domains/engineering-protocols/protocols/work-delegation.protocol.md) | 3.991 | 4 enlaces rotos al instalarse | Referencia. Retirarlo del pack `spec-driven`. |
| [release-readiness](../../library/domains/engineering-protocols/protocols/release-readiness.protocol.md) | 3.948 | 3 enlaces rotos al instalarse | Referencia. Retirarlo del pack `gitflow`. |
| [repository-state](../../library/domains/engineering-protocols/protocols/repository-state.protocol.md) | 3.937 | 7 enlaces rotos al instalarse | Referencia. Retirarlo del pack `gitflow`. |
| [completion-and-stop](../../library/domains/engineering-protocols/protocols/completion-and-stop.protocol.md) | 3.874 | 1 enlace roto al instalarse | Referencia. Retirarlo del pack `spec-driven`. |
| [interface-conformance](../../library/domains/engineering-protocols/protocols/interface-conformance.protocol.md) | 3.618 | fuera de los packs | Referencia. No instalar. |

## Patrones, notas, antipatrones y referencias

24 activos, 43.884 tokens en total.

| Activo | Tokens | Medido | Decisión propuesta |
|---|---:|---|---|
| [prior-art](../../library/domains/engineering-protocols/references/prior-art.reference.md) | 4.518 | fuera de los packs | Referencia para personas. No instalar. |
| [protocol-scenarios](../../library/domains/engineering-protocols/examples/protocol-scenarios.example.md) | 3.857 | fuera de los packs | Referencia para personas. No instalar. |
| [context-compaction](../../library/domains/context-engineering/patterns/context-compaction.pattern.md) | 2.362 | fuera de los packs | Referencia para personas. No instalar. |
| [vendor-coupled-protocol](../../library/domains/engineering-protocols/anti-patterns/vendor-coupled-protocol.anti-pattern.md) | 2.241 | fuera de los packs | Referencia para personas. No instalar. |
| [agent-cards-and-trust](../../library/domains/agent-interoperability/architecture-notes/agent-cards-and-trust.architecture-note.md) | 2.211 | fuera de los packs | Referencia para personas. No instalar. |
| [mcp-topology](../../library/domains/mcp-integration/architecture-notes/mcp-topology.architecture-note.md) | 2.193 | fuera de los packs | Referencia para personas. No instalar. |
| [protocol-boundaries](../../library/domains/agent-interoperability/references/protocol-boundaries.references.md) | 2.170 | fuera de los packs | Referencia para personas. No instalar. |
| [self-review-as-independent](../../library/domains/engineering-protocols/anti-patterns/self-review-as-independent.anti-pattern.md) | 2.041 | fuera de los packs | Referencia para personas. No instalar. |
| [just-in-time-retrieval](../../library/domains/context-engineering/patterns/just-in-time-retrieval.pattern.md) | 2.021 | cita archivos propios de KronForge; fuera de los packs | Referencia para personas. No instalar. |
| [persistent-notes](../../library/domains/context-engineering/patterns/persistent-notes.pattern.md) | 2.012 | fuera de los packs | Referencia para personas. No instalar. |
| [skill-trust-boundaries](../../library/domains/agent-supply-chain/architecture-notes/skill-trust-boundaries.architecture-note.md) | 2.010 | 1 enlace roto al instalarse | Referencia. Retirarla del pack `data-privacy`. |
| [unverified-gate-claim](../../library/domains/engineering-protocols/anti-patterns/unverified-gate-claim.anti-pattern.md) | 1.946 | fuera de los packs | Referencia para personas. No instalar. |
| [untrusted-external-instructions](../../library/domains/agent-supply-chain/anti-patterns/untrusted-external-instructions.anti-pattern.md) | 1.933 | fuera de los packs | Referencia para personas. No instalar. |
| [least-privilege-skill-tools](../../library/domains/agent-supply-chain/patterns/least-privilege-skill-tools.pattern.md) | 1.847 | 2 enlaces rotos al instalarse | Referencia. Retirarla del pack `security`. |
| [subagent-contract](../../library/domains/ai-agent-engineering/patterns/subagent-contract.pattern.md) | 1.588 | fuera de los packs | Referencia para personas. No instalar. |
| [agent-roles-and-handoffs](../../library/domains/ai-agent-engineering/patterns/agent-roles-and-handoffs.pattern.md) | 1.266 | 2 enlaces rotos al instalarse | Referencia. Retirarla del pack `agents-first`. |
| [context-layers](../../library/domains/context-engineering/architecture-notes/context-layers.architecture-note.md) | 1.189 | fuera de los packs | Referencia para personas. No instalar. |
| [token-budget-context-routing](../../library/domains/context-engineering/patterns/token-budget-context-routing.pattern.md) | 1.035 | fuera de los packs | Referencia para personas. No instalar. |
| [progressive-context](../../library/domains/context-engineering/patterns/progressive-context.pattern.md) | 1.034 | fuera de los packs | Referencia para personas. No instalar. |
| [subagent-systems](../../library/domains/ai-agent-engineering/architecture-notes/subagent-systems.architecture-note.md) | 1.031 | fuera de los packs | Referencia para personas. No instalar. |
| [documentation-as-code](../../library/domains/documentation-knowledge/patterns/documentation-as-code.pattern.md) | 886 | fuera de los packs | Referencia para personas. No instalar. |
| [explicit-validation-hook](../../library/domains/hooks-workflows/patterns/explicit-validation-hook.pattern.md) | 877 | fuera de los packs | Referencia. Falta un hook real que lo aplique. |
| [invented-commands](../../library/domains/documentation-knowledge/anti-patterns/invented-commands.anti-pattern.md) | 870 | 1 enlace roto al instalarse | Reemplazar por una verificación automática de comandos. |
| [accessibility-standards](../../library/domains/experience-accessibility/references/accessibility-standards.references.md) | 746 | fuera de los packs | Referencia para personas. No instalar. |
