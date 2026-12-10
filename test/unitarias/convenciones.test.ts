// Semana VII: reglas de nombres de rama y mensajes de commit que aplica la etapa 1 de la CI.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore: script de la CI en JavaScript
import { ramaValida, commitValido } from "../../ci/convenciones.mjs";

describe("GC-01 · Convenciones de configuración (CONTRIBUTING.md)", () => {
  it("GC-01.1 acepta ramas con prefijo de la estrategia", () => {
    for (const r of ["evolutivo/A1-reserva-lote", "correctivo/NC-11-fecha", "version/v0.3.0", "proceso/gestion-configuracion"]) {
      assert.equal(ramaValida(r), true, r);
    }
  });
  it("GC-01.2 rechaza ramas sin prefijo o con nombres libres", () => {
    for (const r of ["main", "cambios", "feature/x", "evolutivo/", "evolutivo/con espacios"]) {
      assert.equal(ramaValida(r), false, r);
    }
  });
  it("GC-01.3 acepta commits tipo(alcance): descripción y los merges", () => {
    for (const c of ["feat(A1): reservar el lote de avisos pendientes", "test: pruebas de ciclos solapados", "Merge branch 'main' into evolutivo/A2"]) {
      assert.equal(commitValido(c), true, c);
    }
  });
  it("GC-01.4 rechaza mensajes poco descriptivos o sin tipo", () => {
    for (const c of ["cambios", "fix: arreglo", "update ProgramadorRecordatorios.ts", "Feat: algo nuevo y largo"]) {
      assert.equal(commitValido(c), false, c);
    }
  });
});
