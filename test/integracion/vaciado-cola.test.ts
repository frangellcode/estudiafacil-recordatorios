// Semana VIII · Optimización A6: el ciclo del cron vacía la cola por lotes.
// MT-07: un pico mayor que LOTE_MAX sale en un solo ciclo, sin pasar del presupuesto de tiempo
// y sin gastar los reintentos de los avisos que fallan.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ProgramadorRecordatorios, LOTE_MAX, MAX_INTENTOS } from "../../src/ProgramadorRecordatorios.ts";
import type { CanalNotificacion } from "../../src/canales/CanalNotificacion.ts";
import { RepoMemoria, UsuariosMemoria, CanalEspia, ana, fechaLimite } from "../dobles.ts";

const despues = new Date(fechaLimite.getTime() + 1);
const enMin = (m: number) => new Date(despues.getTime() + m * 60_000);

/** Repositorio que cuenta las reservas y adelanta el reloj falso `msPorLote` en cada una. */
class RepoConReloj extends RepoMemoria {
  lotes: number[] = [];
  hora = 0;
  msPorLote = 0;
  override async reservarPendientes(ahora: Date, limite: number, hasta: Date) {
    const lote = await super.reservarPendientes(ahora, limite, hasta);
    this.lotes.push(lote.length);
    this.hora += this.msPorLote;
    return lote;
  }
}

async function escenario(n: number, canal: CanalNotificacion, msPorLote = 0) {
  const repo = new RepoConReloj();
  repo.msPorLote = msPorLote;
  const p = new ProgramadorRecordatorios([canal], repo, new UsuariosMemoria([ana]), { reloj: () => repo.hora });
  for (let i = 0; i < n; i++) await p.programarAviso(i, 1, `Tarea ${i}`, fechaLimite);
  return { p, repo };
}

describe("MT-07 · A6: el ciclo vacía la cola por lotes", () => {
  it("MT-07.1 un pico de 3 000 avisos sale completo en un solo ciclo, sin duplicados", async () => {
    const canal = new CanalEspia("push");
    const { p, repo } = await escenario(3_000, canal);
    const res = await p.procesarPendientes(despues);
    assert.equal(res.filter((r) => r.exito).length, 3_000);
    assert.equal(canal.llamadas, 3_000);
    assert.deepEqual(repo.lotes, [500, 500, 500, 500, 500, 500, 0]); // sigue reservando de 500 en 500
  });

  it("MT-07.2 con un lote incompleto no consulta de nuevo la base de datos", async () => {
    const { p, repo } = await escenario(LOTE_MAX - 1, new CanalEspia("push"));
    await p.procesarPendientes(despues);
    assert.deepEqual(repo.lotes, [LOTE_MAX - 1]);
  });

  it("MT-07.3 no empieza otro lote a los 45 s; el resto queda libre para el próximo ciclo", async () => {
    const { p, repo } = await escenario(4 * LOTE_MAX, new CanalEspia("push"), 15_000);
    assert.equal((await p.procesarPendientes(despues)).length, 3 * LOTE_MAX); // 15, 30 y 45 s
    repo.msPorLote = 0;
    assert.equal((await p.procesarPendientes(enMin(1))).length, LOTE_MAX);
  });

  it("MT-07.4 un aviso que falla cuenta un solo intento por ciclo y se reintenta en el próximo", async () => {
    const canal = new CanalEspia("push", true, "rechaza");
    const { p, repo } = await escenario(LOTE_MAX, canal);
    const intentos = () => new Set([...repo.datos.values()].map((r) => r.intentos));
    await p.procesarPendientes(despues);
    assert.deepEqual(repo.lotes, [LOTE_MAX, 0]);   // volvió a mirar la cola y no los tomó otra vez
    assert.deepEqual(intentos(), new Set([1]));
    await p.procesarPendientes(enMin(1));
    assert.deepEqual(intentos(), new Set([2]));
    assert.ok(2 < MAX_INTENTOS);
  });

  it("MT-07.5 dos ciclos solapados vacían la misma cola sin enviar ningún aviso dos veces", async () => {
    const canal = new CanalEspia("push");
    const { p } = await escenario(2_200, canal);
    const [a, b] = await Promise.all([p.procesarPendientes(despues), p.procesarPendientes(despues)]);
    assert.equal(a.length + b.length, 2_200);
    assert.equal(canal.llamadas, 2_200);
  });
});
