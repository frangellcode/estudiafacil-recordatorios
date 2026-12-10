# EstudiaFácil · Programador de Recordatorios

[![CI · Programador de Recordatorios](https://github.com/frangellcode/estudiafacil-recordatorios/actions/workflows/ci.yml/badge.svg)](https://github.com/frangellcode/estudiafacil-recordatorios/actions/workflows/ci.yml)

Componente de EstudiaFácil que avisa al estudiante antes de que venza una tarea (RF-03) y
reprograma o cancela el aviso cuando la tarea cambia (RF-04). Proyecto de Ingeniería de Software II (UAPA).

| Versión | Unidad / semana | Cambio |
|---|---|---|
| v0.2.0 | Unidad II | Patrón Strategy para los canales de notificación |
| v0.2.1 | Unidad III–IV | 10 no conformidades corregidas; línea base de métricas |
| v0.2.2 | Semana V | Mantenimiento A3/A4: refactor de `enviarAviso()` y mutación 100 % |
| v0.2.3 | Semana VI | A5: máximo 5 intentos de envío, integrado con CI |
| v0.3.0 | Semana VII | A1 reserva del lote + envíos únicos; A2 concurrencia 10, timeout y circuit breaker; gestión de configuración |

## Uso

```bash
npm ci
npm test              # batería completa
npm run ci:pruebas    # pruebas + cobertura mínima 100 %
npm run ci:complejidad
npm run ci:mutantes
```

## Integración continua

`.github/workflows/ci.yml` se ejecuta en cada push a `main` y en cada pull request:
integración (dependencias fijadas + `tsc`), pruebas con cobertura 100 %, calidad
(CC ≤ 5 y mutación ≥ 90 %) y resultados (resumen y reportes descargables).

## Gestión de configuración

`main` está protegida: los cambios entran solo por pull request desde ramas de trabajo
(`evolutivo/`, `correctivo/`, `perfectivo/`, `adaptativo/`, `proceso/`, `version/`), con la CI en verde
y la revisión resuelta. Cada versión es una etiqueta `vX.Y.Z` con su Release y su entrada en
[`CHANGELOG.md`](CHANGELOG.md). Las reglas completas están en [`CONTRIBUTING.md`](CONTRIBUTING.md).
