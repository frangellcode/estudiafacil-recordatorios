# Gestión de configuración del Programador de Recordatorios

Este documento define cómo evoluciona el código del componente: qué ramas existen, cómo se
escriben los commits, cómo se integra un cambio a `main` y cómo se identifica cada versión.
Aplica desde la Semana VII (v0.3.0).

## 1. Elementos bajo control de configuración

| Elemento | Dónde vive |
|---|---|
| Código fuente del componente | `src/` |
| Pruebas y dobles de prueba | `test/` |
| Scripts de métricas y de la CI | `metricas/`, `ci/` |
| Flujo de integración continua | `.github/workflows/ci.yml` |
| Entorno exacto (Node, TypeScript, dependencias) | `package.json`, `package-lock.json`, `tsconfig.json` |
| Esquema de la base de datos | `bd/migraciones/` |
| Historial de versiones | `CHANGELOG.md` y etiquetas `vX.Y.Z` |

Lo que se genera (`node_modules/`, `coverage/`, `reporte/`) no se versiona.

## 2. Estrategia de ramas

Se usa un flujo basado en `main` con ramas de trabajo cortas (similar a GitHub Flow):

- **`main`** es la línea base: siempre compila, pasa la CI y cada versión publicada es una etiqueta
  sobre ella. Está protegida: no acepta `push` directo ni `force push`; solo entra código por
  pull request con las cuatro etapas de la CI en verde y las conversaciones de revisión resueltas.
- **Ramas de trabajo**: salen de la última `main`, resuelven una sola cosa y se borran al integrarse.
  El prefijo indica el tipo de cambio (los tipos de mantenimiento de la Semana V):

| Prefijo | Para qué | Ejemplo |
|---|---|---|
| `evolutivo/` | Funcionalidad nueva o mejora del plan de acción | `evolutivo/A1-reserva-lote` |
| `correctivo/` | Corregir un defecto encontrado | `correctivo/NC-11-fecha-utc` |
| `perfectivo/` | Refactorizar o mejorar rendimiento sin cambiar el comportamiento | `perfectivo/A3-enviar-aviso` |
| `adaptativo/` | Adaptar a un cambio del entorno (Node, dependencias, servicios) | `adaptativo/node-26` |
| `proceso/` | CI, documentación y reglas del repositorio | `proceso/gestion-configuracion` |
| `version/` | Preparar una versión: número, CHANGELOG y notas | `version/v0.3.0` |

Si dos ramas tocan el mismo archivo, la segunda en integrarse actualiza su rama con `main`
(merge de `main` en la rama), resuelve el conflicto y vuelve a pasar la CI antes del merge.

## 3. Commits

Un commit = un paso lógico que deja el proyecto compilando. El asunto sigue el formato de
Conventional Commits, en español y en modo descriptivo:

```
tipo(alcance): descripción técnica de al menos 10 caracteres
```

Tipos: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `ci`, `build`, `chore`, `revert`.
El alcance es opcional e indica la acción o la pieza (`A1`, `A2`, `canales`, `ci`).
El cuerpo explica el porqué cuando no es evidente. La etapa 1 de la CI rechaza el pull request
si la rama o algún commit no cumplen el formato (`ci/convenciones.mjs`).

## 4. Integración: pull request y revisión

1. Crear la rama desde `main` actualizada y hacer los commits.
2. Abrir el pull request hacia `main` con la plantilla (qué cambia, cómo se verificó, lista de revisión).
3. La CI valida convenciones, tipos, pruebas (cobertura 100 %), complejidad (CC ≤ 5) y mutación (≥ 90 %).
4. Revisión de código según `.github/CODEOWNERS`: cada observación se responde con un commit en
   la misma rama, y la conversación se marca como resuelta.
5. Con la CI en verde y sin conversaciones abiertas, se integra con **merge commit** (no squash),
   para conservar los commits de la rama y que el merge marque dónde entró el cambio.
6. Se borra la rama.

## 5. Versiones

Versionado semántico (`MAYOR.MENOR.PARCHE`): mientras el componente esté en `0.x`, un cambio
de interfaz o una funcionalidad nueva sube MENOR y una corrección sube PARCHE.

1. Rama `version/vX.Y.Z`: sube `version` en `package.json` y `package-lock.json` y mueve las
   entradas de *Sin publicar* a la nueva versión en `CHANGELOG.md`.
2. Pull request y merge como cualquier cambio.
3. Etiqueta anotada sobre el merge en `main`: `git tag -a vX.Y.Z -m "..."` y `git push origin vX.Y.Z`.
4. Release de GitHub sobre la etiqueta, con las notas del CHANGELOG.

Para volver a una versión: `git checkout vX.Y.Z`. Para corregir una versión publicada se crea
`correctivo/...` desde `main` y se publica un PARCHE; las etiquetas nunca se mueven.
