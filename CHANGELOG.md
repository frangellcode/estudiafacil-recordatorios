# Historial de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y
[versionado semántico](https://semver.org/lang/es/). Cada versión tiene su etiqueta en git.

## [Sin publicar]

## [1.0.0] - 2026-12-31

Primera versión con aplicación ejecutable. Es la versión del Proyecto Final.

### Agregado
- Aplicación web (`npm start`): crear, reprogramar, completar y eliminar tareas, ver los avisos recibidos,
  simular la caída de un servicio, adelantar el reloj y medir un pico de 3 000 avisos.
- Repositorios sobre PostgreSQL en `app/datos/`, con migraciones automáticas. Sin `BD_URL` se usa PostgreSQL
  integrado (PGlite), así que no hay que instalar una base de datos.
- Pruebas de la aplicación por HTTP (`npm run ci:app`) y etapa de la CI que las ejecuta contra PostgreSQL 18.

### Corregido
- NC-11: si el proceso se caía después de registrar un envío y antes de entregarlo, el aviso no salía
  nunca. Ahora se retoma cuando vence la reserva (5 minutos).
- NC-06: si la base de datos falla después de una entrega, el siguiente ciclo completa el guardado sin
  repetir el envío.
- A7: el aviso de un usuario eliminado se cancela en el primer ciclo, en vez de tomarse cada 5 minutos.

### Cambiado
- `RepositorioRecordatorios.registrarEnvio()` recibe la hora del ciclo y la hora desde la que un registro se
  considera abandonado.
- El análisis de mutantes prueba varios a la vez.

## [0.3.1] - 2026-12-31

### Cambiado
- A6: el ciclo del cron toma lotes de 500 hasta vaciar la cola, con un presupuesto de 45 s. Un aviso
  que falla espera 30 s y se reintenta en el próximo ciclo, no en el mismo.

### Agregado
- Monitoreo del ciclo del cron contra PostgreSQL (`monitoreo/monitor.ts`, `npm run monitoreo`).

### Nota sobre la v0.3.0
- La cifra "3 000 avisos en 16.7 s" se midió en la rama de A2, antes de integrarla con A1. La v0.3.0
  publicada procesa como máximo 500 avisos por ciclo (`LOTE_MAX`). A6 lo corrige.

## [0.3.0] - 2026-12-09

### Agregado
- Estrategia de ramas, convenciones de commits y proceso de versiones (`CONTRIBUTING.md`).
- Plantilla de pull request y responsables de revisión (`.github/CODEOWNERS`).
- La etapa 1 de la CI verifica el nombre de la rama y el formato de los commits (`ci/convenciones.mjs`).
- A1: cada ciclo del cron reserva su lote (`reservarPendientes`, `FOR UPDATE SKIP LOCKED`) por 5 minutos
  y cada aviso se registra en `envios` con `UNIQUE (id_recordatorio, fecha_aviso)`: 0 duplicados con
  ciclos solapados. Migración `bd/migraciones/001_a1_reserva_y_envios.sql`.
- A2: el ciclo del cron procesa hasta 10 avisos a la vez, cada canal tiene un timeout de 3 s y
  un circuit breaker (5 fallos seguidos → se salta 60 s). 3 000 avisos en 16.7 s (meta < 60 s).

### Cambiado
- `RepositorioRecordatorios`: `pendientesHasta()` se reemplaza por `reservarPendientes()`,
  `registrarEnvio()` y `anularEnvio()`. Los avisos con 5 intentos ya no se leen en cada ciclo.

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

[Sin publicar]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v0.3.1...v1.0.0
[0.3.1]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v0.2.3...v0.3.0
[0.2.3]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/frangellcode/estudiafacil-recordatorios/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/frangellcode/estudiafacil-recordatorios/releases/tag/v0.2.1
