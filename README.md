# EstudiaFácil · Programador de Recordatorios

[![CI · Programador de Recordatorios](https://github.com/frangellcode/estudiafacil-recordatorios/actions/workflows/ci.yml/badge.svg)](https://github.com/frangellcode/estudiafacil-recordatorios/actions/workflows/ci.yml)

Aplicación y componente de EstudiaFácil que avisan al estudiante antes de que venza una tarea (RF-03) y
reprograman o cancelan el aviso cuando la tarea cambia (RF-04). Proyecto de Ingeniería de Software II (UAPA).

| Versión | Unidad / semana | Cambio |
|---|---|---|
| v0.2.0 | Unidad II | Patrón Strategy para los canales de notificación |
| v0.2.1 | Unidad III–IV | 10 no conformidades corregidas; línea base de métricas |
| v0.2.2 | Semana V | Mantenimiento A3/A4: refactor de `enviarAviso()` y mutación 100 % |
| v0.2.3 | Semana VI | A5: máximo 5 intentos de envío, integrado con CI |
| v0.3.0 | Semana VII | A1 reserva del lote + envíos únicos; A2 concurrencia 10, timeout y circuit breaker; gestión de configuración |
| v0.3.1 | Semana VIII | A6: el ciclo vacía la cola por lotes (3 000 avisos en unos 17 s); monitor con PostgreSQL |
| **v1.0.0** | Proyecto Final | Aplicación web; NC-11 (envío interrumpido) y A7 (usuario eliminado) corregidos; CI con PostgreSQL |

## Ejecutar la aplicación

Solo hace falta [Node.js](https://nodejs.org) 24 o superior.

```bash
npm ci
npm start             # abre http://localhost:3000
```

Los datos se guardan en la carpeta `datos/`; para empezar de cero, detén la aplicación y bórrala. Con
`BD_URL=postgres://...` usa un servidor PostgreSQL, y con `PUERTO=8080` cambia el puerto. Firebase, la
notificación local y el correo son simulados: la pantalla muestra lo que habría recibido el estudiante.

| Carpeta | Contenido |
|---|---|
| `src/` | El componente: Programador de Recordatorios, canales y resiliencia |
| `app/` | La aplicación: servidor, cron, gestor de tareas, repositorios y página |
| `bd/migraciones/` | Esquema de la base de datos |
| `test/`, `test-app/` | Pruebas del componente y de la aplicación |
| `metricas/`, `monitoreo/`, `ci/` | Complejidad, mutación, carga e integración continua |

## Pruebas

```bash
npm test              # batería del componente
npm run ci:pruebas    # pruebas + cobertura mínima 100 %
npm run ci:app        # aplicación por HTTP, con el SQL real
npm run ci:complejidad
npm run ci:mutantes
```

## Integración continua

`.github/workflows/ci.yml` se ejecuta en cada push a `main` y en cada pull request:
integración (dependencias fijadas + `tsc`), pruebas con cobertura 100 %, aplicación contra
PostgreSQL 18, calidad (CC ≤ 5 y mutación ≥ 90 %) y resultados (resumen y reportes descargables).

## Monitoreo

`npm run monitoreo` ejecuta el ciclo del cron con reloj real contra una base de datos PostgreSQL temporal
(`BD_URL`, con `pg_stat_statements` activo) y registra el retraso de los avisos, la cola, los errores y el
consumo de recursos. **Borra el esquema `public` de esa base de datos**: no usar una con datos reales.

```bash
BD_URL=postgres://usuario@127.0.0.1:5432/monitoreo npm run monitoreo -- src despues reporte/monitoreo 3000
```

## Gestión de configuración

`main` está protegida: los cambios entran solo por pull request desde ramas de trabajo
(`evolutivo/`, `correctivo/`, `perfectivo/`, `adaptativo/`, `proceso/`, `version/`), con la CI en verde
y la revisión resuelta. Cada versión es una etiqueta `vX.Y.Z` con su Release y su entrada en
[`CHANGELOG.md`](CHANGELOG.md). Las reglas completas están en [`CONTRIBUTING.md`](CONTRIBUTING.md).
