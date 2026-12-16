// Semana VI · Cambio evolutivo A5 del plan de la Unidad IV: máximo 5 intentos de envío por aviso.
// MT-04: un aviso que ningún canal entrega ya no se reintenta para siempre en cada ciclo del cron.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ProgramadorRecordatorios, MAX_INTENTOS } from "../../src/ProgramadorRecordatorios.ts";
import { RepoMemoria, UsuariosMemoria, CanalEspia, ana, fechaLimite } from "../dobles.ts";

const crear = (canales = [new CanalEspia("push", true, "error")], repo = new RepoMemoria()) =>
  ({ p: new ProgramadorRecordatorios(canales, repo, new UsuariosMemoria([ana])), repo });
const despues = new Date(fechaLimite.getTime() + 1);

describe("MT-04 · A5: límite de intentos de envío", () => {
  it("MT-04.1 cada ciclo sin entrega suma un intento y queda guardado", async () => {
    const { p, repo } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    const antes = repo.escrituras;
    await p.enviarAviso(r, ana);
    assert.equal(repo.escrituras - antes, 1); // el intento se escribe en la BD, no solo en memoria
    await p.enviarAviso(r, ana);
    assert.equal(repo.datos.get(r.idRecordatorio)?.intentos, 2);
    assert.equal(r.enviado, false);
  });

  it("MT-04.2 el cron deja de intentar después de 5 ciclos fallidos", async () => {
    const canal = new CanalEspia("push", true, "error");
    const { p } = crear([canal]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    let ultimo;
    for (let ciclo = 1; ciclo <= MAX_INTENTOS + 2; ciclo++) {
      // Semana VIII (A6): cada ciclo tiene su hora; dentro del mismo minuto no hay reintento.
      ultimo = await p.procesarPendientes(new Date(despues.getTime() + (ciclo - 1) * 60_000));
    }
    assert.equal(MAX_INTENTOS, 5);
    assert.equal(canal.llamadas, 5);
    assert.equal(r.intentos, 5);
    // Semana VII (A1): la reserva del lote ya no trae avisos agotados (WHERE intentos < 5),
    // así que el ciclo 7 no recibe nada; si alguien lo envía directo, se bloquea igual.
    assert.deepEqual(ultimo, []);
    assert.deepEqual(await p.enviarAviso(r, ana), { exito: false, canal: "ninguno", detalle: "se agotaron los 5 intentos de envío" });
    assert.equal(canal.llamadas, 5);
  });

  it("MT-04.3 con 4 intentos fallidos todavía se intenta el quinto", async () => {
    const canal = new CanalEspia("push");
    const { p } = crear([canal]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    r.intentos = MAX_INTENTOS - 1;
    assert.deepEqual(await p.enviarAviso(r, ana), { exito: true, canal: "push" });
    assert.equal(canal.llamadas, 1);
  });

  it("MT-04.4 una entrega exitosa no cuenta como intento fallido", async () => {
    const { p } = crear([new CanalEspia("push")]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    r.intentos = 2;
    await p.enviarAviso(r, ana);
    assert.equal(r.intentos, 2);
    assert.equal(r.enviado, true);
  });

  it("MT-04.5 reprogramar la tarea devuelve los 5 intentos al aviso", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    r.intentos = MAX_INTENTOS;
    const nuevo = await p.reprogramarAviso(r.idRecordatorio, new Date(fechaLimite.getTime() + 86_400_000));
    assert.equal(nuevo.intentos, 0);
    assert.notEqual((await p.enviarAviso(nuevo, ana)).detalle, "se agotaron los 5 intentos de envío");
  });
});
