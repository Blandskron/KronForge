# ADR-0014 — Un bloque marcado en los archivos del equipo

- **Estado:** `proposed`
- **Fecha:** 2026-12-29
- **Responsable:** owner del repositorio
- **Relacionado:** [ADR-0010](ADR-0010-pinned-installation-and-trust.md) y [ADR-0012](ADR-0012-universal-evolution-architecture.md)

## Contexto

Hasta la 3.5.0, KronForge era dueño de archivos enteros. Un `CLAUDE.md` previo impedía instalar, agregar una regla al `AGENTS.md` generado bloqueaba `update`, y `--force` borraba esa regla. Si el equipo ya tenía su `AGENTS.md`, el índice quedaba en un archivo aparte que ningún agente lee. Los otros 10 repositorios Kron están en ese caso.

## Decisión

En `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` y `.github/copilot-instructions.md`, KronForge escribe solo entre dos líneas:

```text
<!-- kronforge:inicio. … -->
<!-- kronforge:fin -->
```

- Lo de fuera es del equipo: se conserva byte a byte y prevalece si contradice al bloque.
- Si KronForge creó el archivo, el bloque lleva todo el contenido. Si ya existía, solo lo que falta: el índice o la línea que importa `AGENTS.md`.
- Un bloque editado o quitado se respeta y se informa. `--force` lo repone, sin tocar lo de fuera.
- Con marcas incompletas o repetidas, un enlace simbólico o un archivo que no es texto, no se escribe ni con `--force`.
- Un conflicto afecta a un solo archivo: no detiene el resto de la operación.
- Guías, skills y la regla de Cursor siguen siendo archivos enteros con su huella en el lock.

## Alternativas

- **Mantener el archivo sugerido:** no modifica nada, pero el índice no llega al agente.
- **Fusionar el contenido sin marcas:** impide saber qué quitar al desinstalar.

## Consecuencias

- El texto de las marcas pasa a ser un contrato: cambiarlo exige migrar las instalaciones.
- `init` modifica archivos que ya existían, y el cambio se ve en el diff.
- Un `AGENTS.md` que sea un enlace simbólico se queda sin índice; la CLI lo avisa.
- Una versión anterior a la 3.6 que lea el lock nuevo informará deriva en esos archivos.

## Evidencia

`tests/operational-foundation.test.mjs` compara el repositorio byte a byte antes y después de instalar y retirar, con archivos vacíos, sin salto final, CRLF y no UTF-8. Las sondas p04, p05, p15 y p17 de `evals/probes.mjs` cubren los casos del contexto.
