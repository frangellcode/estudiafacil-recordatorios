# Historial de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y
[versionado semántico](https://semver.org/lang/es/). Cada versión tiene su etiqueta en git.

## [Sin publicar]

### Agregado
- Estrategia de ramas, convenciones de commits y proceso de versiones (`CONTRIBUTING.md`).
- Plantilla de pull request y responsables de revisión (`.github/CODEOWNERS`).
- La etapa 1 de la CI verifica el nombre de la rama y el formato de los commits (`ci/convenciones.mjs`).
- A2: el ciclo del cron procesa hasta 10 avisos a la vez, cada canal tiene un timeout de 3 s y
  un circuit breaker (5 fallos seguidos → se salta 60 s). 3 000 avisos en 16.7 s (meta < 60 s).

## [0.2.3] - 2026-12-07
### Agregado
- A5: máximo 5 intentos de envío por aviso; reprogramar devuelve los intentos.
- Integración continua con GitHub Actions en cuatro etapas (integración, pruebas, calidad, resultados).

## [0.2.2] - 2026-11-29
### Cambiado
- A3: `enviarAviso()` refactorizado con Extraer método (CC 10 → 4); `validarDatos()` descompuesto.
### Agregado
- A4: pruebas que matan los mutantes M11, M13 y M17 (mutación 100 %).

## [0.2.1] - 2026-11-29
### Corregido
- Diez no conformidades de la Unidad III (NC-01 a NC-10). Línea base de métricas de la Unidad IV.

[Sin publicar]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v0.2.3...HEAD
[0.2.3]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/frangellcode/estudiafacil-recordatorios/releases/tag/v0.2.1
