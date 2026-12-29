# ADR-0013 — El efecto medido decide qué instala KronForge

- **Estado:** `proposed`
- **Fecha:** 2026-12-28
- **Responsable:** owner del repositorio
- **Relacionado:** [ADR-0004](ADR-0004-agent-skills-projection-and-spec-freshness.md), [ADR-0007](ADR-0007-evidence-citation-not-dependency.md), [ADR-0009](ADR-0009-pack-composition-and-distribution.md), [ADR-0010](ADR-0010-pinned-installation-and-trust.md) y [ADR-0012](ADR-0012-universal-evolution-architecture.md)

## Contexto

La [auditoría de la versión 3.5.0](../audits/KRONFORGE_AUDIT_2026-12.md) encontró que los controles propios pasan y aun así el resultado para el agente es débil:

- Claude Code 2.1.220 no recibe los skills que instala ningún perfil, ni el `AGENTS.md` generado.
- Los 13 prompts de dominio piden aprobación para trabajo reversible.
- Un repositorio con 8 bytes de contenido obtiene 100 de 100.
- El catálogo marca `stable` en 73 activos. Ese estado describe el contrato del archivo; no dice si ayuda a un agente.

La evidencia externa apunta en dos direcciones. Los skills curados [mejoran el éxito en promedio](https://arxiv.org/abs/2602.12670), pero algunos lo empeoran, y los archivos de contexto [suben el costo sin mejorar en general el resultado](https://arxiv.org/abs/2602.11988).

**Sin comprobar:** que los activos de KronForge mejoren el trabajo de un agente. Todavía no hay ninguna medición.

## Decisión propuesta

1. **Entregado significa cargado por un cliente.** Cada forma de instalar se comprueba capturando lo que el cliente recibe, no revisando que el archivo exista.
2. **El efecto se publica por activo.** El catálogo agrega el campo `effect`, con los valores `unmeasured`, `improves`, `no-difference` y `worsens`, y un enlace al resultado. `status` conserva su significado. Es un cambio aditivo sobre el esquema v3.
3. **Por defecto solo se instala lo que mejora.** Rige desde la 4.0. Lo demás sigue disponible por nombre y en el portal.
4. **Aprobación solo para lo irreversible.** Los activos dejan de pedir permiso para trabajo que se puede deshacer. Ese límite lo ponen el proyecto y su cliente.
5. **«Verificado» exige evidencia.** Ningún comando escribe ese estado sin un comando ejecutado, su resultado, la fecha y el commit.
6. **Kron es un banco de pruebas, no una dependencia.** El núcleo no nombra ningún proyecto y la comprobación del ecosistema acepta cualquier carpeta. Desde la 4.5 una mejora debe repetirse también fuera de Kron.

### Cuándo se dice que algo mejora

Al menos tres casos, dos modelos y 30 ejecuciones por condición, con el intervalo de 95 % de la diferencia por encima de cero. Con 30 ejecuciones solo se distinguen diferencias de unos 35 puntos; para ver 20 puntos hacen falta unas 100. El piloto dirá cuánto cuesta cada ejecución y con ese dato se decide cuántas conviene hacer.

## Alternativas consideradas

- **Corregir solo las rutas de instalación.** Hace que el contenido llegue, pero no dice si ayuda. Queda como primer paso, no como decisión completa.
- **Cambiar el significado de `stable`.** Obligaría a reinterpretar 73 activos a quien ya consume el catálogo. Se prefiere un campo nuevo.
- **Retirar ya el contenido que parece genérico.** Sin medirlo sería tan infundado como conservarlo.

## Consecuencias

### Positivas

- La versión publicada se puede comparar con la anterior por lo que logra un agente.
- Quien instala sabe qué está probado y qué no.

### Negativas y riesgos

- Medir cuesta dinero y depende de un proveedor. Cada resultado declara modelo, cliente y fecha, y caduca con una generación nueva de modelos.
- La instalación por defecto puede quedar muy pequeña. Es preferible a llenar el contexto con texto que no ayuda. Durante la 3.x se conservan los packs actuales.
- Instalar en carpetas nativas toca lugares que el equipo también usa. Se mitiga con un bloque marcado y con el registro de archivos propios en el lock.

## Validación

- Cada meta del [roadmap](../ROADMAP.md) tiene un comando en [`evals/`](../../evals/README.md).
- La decisión se revisa si dos rondas seguidas no distinguen nada, o si una mejora medida no se repite en repositorios reales.
