// Pruebas unitarias del contexto ProgramadorRecordatorios.
// Los canales y la base de datos se reemplazan por dobles, así cada método se valida aislado.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ProgramadorRecordatorios } from "../../src/ProgramadorRecordatorios.ts";
import { RepoMemoria, UsuariosMemoria, CanalEspia, ana, fechaLimite, horas } from "../dobles.ts";

const crear = (canales = [new CanalEspia("push")], repo = new RepoMemoria()) =>
  ({ p: new ProgramadorRecordatorios(canales, repo, new UsuariosMemoria([ana])), repo });

// ======================================================================
describe("CP-01 · UC1 Registrar tarea → programarAviso()", () => {
  it("CP-01.1 [correcto] crea el aviso 24 h antes por defecto, pendiente y guardado", async () => {
    const { p, repo } = crear();
    const r = await p.programarAviso(10, 1, "Tarea 3 Ing. Software II", fechaLimite);
    assert.equal(fechaLimite.getTime() - r.fechaAviso.getTime(), horas(24));
    assert.equal(r.enviado, false);
    assert.equal(r.cancelado, false);
    assert.equal(repo.datos.get(r.idRecordatorio), r);
  });

  it("CP-01.2 [correcto] respeta las horas elegidas por el estudiante y lo indica en el mensaje", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Parcial de Cálculo", fechaLimite, 2);
    assert.equal(fechaLimite.getTime() - r.fechaAviso.getTime(), horas(2));
    assert.equal(r.mensaje, '"Parcial de Cálculo" vence en 2 horas');
  });

  it("CP-01.3 [límite] con 1 hora el mensaje usa singular", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Foro", fechaLimite, 1);
    assert.equal(r.mensaje, '"Foro" vence en 1 hora');
  });

  it("CP-01.4 [límite] acepta el máximo de 168 h (7 días) y rechaza 169 h", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Proyecto final", fechaLimite, 168);
    assert.equal(fechaLimite.getTime() - r.fechaAviso.getTime(), horas(168));
    await assert.rejects(p.programarAviso(10, 1, "Proyecto final", fechaLimite, 169), /horas/i);
  });

  it("CP-01.5 [límite] la misma fecha en hora de RD (-04:00) y en UTC produce el mismo aviso (incidencia #6)", async () => {
    const { p } = crear();
    const rd = await p.programarAviso(10, 1, "Tarea", new Date("2026-12-04T23:59:00-04:00"));
    const utc = await p.programarAviso(11, 1, "Tarea", new Date("2026-12-05T03:59:00Z"));
    assert.equal(rd.fechaAviso.toISOString(), utc.fechaAviso.toISOString());
  });

  it("CP-01.6 [inválido] una fecha límite inválida se rechaza y no se guarda nada", async () => {
    const { p, repo } = crear();
    await assert.rejects(p.programarAviso(10, 1, "Tarea", new Date("31/12/2026")), /fecha/i);
    assert.equal(repo.datos.size, 0);
  });

  it("CP-01.7 [inválido] horas 0, negativas, decimales o NaN se rechazan", async () => {
    const { p, repo } = crear();
    for (const h of [0, -5, 1.5, Number.NaN]) {
      await assert.rejects(p.programarAviso(10, 1, "Tarea", fechaLimite, h), /horas/i, `horasAntes=${h}`);
    }
    assert.equal(repo.datos.size, 0);
  });

  it("CP-01.8 [inválido] un título vacío o de solo espacios se rechaza", async () => {
    const { p, repo } = crear();
    await assert.rejects(p.programarAviso(10, 1, "", fechaLimite), /t[ií]tulo/i);
    await assert.rejects(p.programarAviso(10, 1, "   ", fechaLimite), /t[ií]tulo/i);
    assert.equal(repo.datos.size, 0);
  });
});

// ======================================================================
describe("CP-02 · UC3 Editar tarea → reprogramarAviso()", () => {
  it("CP-02.1 [correcto] al cambiar la fecha se recalcula el aviso y conserva su id", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    const nueva = new Date("2026-12-11T23:59:00-04:00");
    const r2 = await p.reprogramarAviso(r.idRecordatorio, nueva);
    assert.equal(r2.idRecordatorio, r.idRecordatorio);
    assert.equal(nueva.getTime() - r2.fechaAviso.getTime(), horas(24));
    assert.equal(r2.enviado, false);
  });

  it("CP-02.2 [límite] si el aviso ya se había enviado y la entrega se pospone, vuelve a quedar pendiente", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    await p.enviarAviso(r, ana);
    assert.equal(r.enviado, true);
    const r2 = await p.reprogramarAviso(r.idRecordatorio, new Date("2026-12-11T23:59:00-04:00"), 6);
    assert.equal(r2.enviado, false);
    assert.equal(r2.canalUsado, undefined);
    assert.equal(r2.mensaje, '"Tarea" vence en 6 horas');
  });

  it("CP-02.3 [inválido] reprogramar un aviso que no existe lanza error", async () => {
    const { p } = crear();
    await assert.rejects(p.reprogramarAviso(999, fechaLimite), /no existe/i);
  });

  it("CP-02.4 [inválido] no se puede reprogramar un aviso cancelado (tarea eliminada)", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    await p.cancelarAviso(r.idRecordatorio);
    await assert.rejects(p.reprogramarAviso(r.idRecordatorio, fechaLimite), /cancelado/i);
  });

  it("CP-02.5 [inválido] una fecha nueva inválida se rechaza y se conserva la anterior", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    const antes = r.fechaAviso.getTime();
    await assert.rejects(p.reprogramarAviso(r.idRecordatorio, new Date("")), /fecha/i);
    assert.equal(r.fechaAviso.getTime(), antes);
  });
});

// ======================================================================
describe("CP-03 · UC4 Eliminar tarea → cancelarAviso()", () => {
  it("CP-03.1 [correcto] cancela el aviso y confirma la operación", async () => {
    const { p, repo } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    assert.equal(await p.cancelarAviso(r.idRecordatorio), true);
    assert.equal(repo.datos.get(r.idRecordatorio)?.cancelado, true);
  });

  it("CP-03.2 [límite] cancelar dos veces no produce error (operación idempotente)", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    await p.cancelarAviso(r.idRecordatorio);
    assert.equal(await p.cancelarAviso(r.idRecordatorio), true);
  });

  it("CP-03.3 [límite] un aviso cancelado no se envía aunque se llame a enviarAviso() directamente", async () => {
    const canal = new CanalEspia("push");
    const { p } = crear([canal]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    await p.cancelarAviso(r.idRecordatorio);
    const res = await p.enviarAviso(r, ana);
    assert.equal(res.exito, false);
    assert.equal(canal.llamadas, 0);
  });

  it("CP-03.4 [inválido] cancelar un id inexistente devuelve false sin lanzar error", async () => {
    const { p } = crear();
    assert.equal(await p.cancelarAviso(999), false);
  });
});

// ======================================================================
describe("CP-04 · UC5 Recibir recordatorio → enviarAviso()", () => {
  it("CP-04.1 [correcto] usa el primer canal en orden de prioridad", async () => {
    const a = new CanalEspia("A"), b = new CanalEspia("B");
    const { p } = crear([a, b]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    const res = await p.enviarAviso(r, ana);
    assert.equal(res.canal, "A");
    assert.equal(r.canalUsado, "A");
    assert.equal(b.llamadas, 0);
  });

  it("CP-04.2 [correcto] salta los canales que no están disponibles para el usuario", async () => {
    const a = new CanalEspia("A", false), b = new CanalEspia("B");
    const { p } = crear([a, b]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    assert.equal((await p.enviarAviso(r, ana)).canal, "B");
    assert.equal(a.llamadas, 0);
  });

  it("CP-04.3 [inválido] si un canal lanza error pasa al siguiente y deja el motivo registrado", async () => {
    const { p } = crear([new CanalEspia("A", true, "error"), new CanalEspia("B", true, "error")]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    const res = await p.enviarAviso(r, ana);
    assert.equal(res.exito, false);
    assert.match(res.detalle ?? "", /A: A lanzó una excepción \| B: B lanzó una excepción/);
  });

  it("CP-04.4 [inválido] si un canal responde exito=false sin excepción, el motivo también se registra", async () => {
    const { p } = crear([new CanalEspia("A", true, "rechaza")]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    const res = await p.enviarAviso(r, ana);
    assert.equal(res.exito, false);
    assert.match(res.detalle ?? "", /A: destinatario rechazado/);
  });

  it("CP-04.5 [límite] si ningún canal está disponible el aviso queda pendiente", async () => {
    const { p } = crear([new CanalEspia("A", false)]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    const res = await p.enviarAviso(r, ana);
    assert.equal(res.exito, false);
    assert.equal(r.enviado, false);
  });

  it("CP-04.6 [límite] un aviso ya enviado no se envía otra vez (cron ejecutado dos veces)", async () => {
    const canal = new CanalEspia("A");
    const { p } = crear([canal]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    await p.enviarAviso(r, ana);
    const segunda = await p.enviarAviso(r, ana);
    assert.equal(segunda.exito, false);
    assert.equal(canal.llamadas, 1);
  });

  it("CP-04.7 [inválido] el programador no se puede crear sin canales", () => {
    assert.throws(() => new ProgramadorRecordatorios([], new RepoMemoria(), new UsuariosMemoria([])), /al menos un canal/);
  });
});

// ======================================================================
describe("CP-05 · UC8 Marcar tarea como completada → cancelarAviso()", () => {
  it("CP-05.1 [correcto] completar la tarea antes del aviso evita que se envíe", async () => {
    const canal = new CanalEspia("A");
    const { p } = crear([canal]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    assert.equal(await p.cancelarAviso(r.idRecordatorio), true);
    const res = await p.procesarPendientes(fechaLimite);
    assert.equal(res.length, 0);
    assert.equal(canal.llamadas, 0);
  });

  it("CP-05.2 [límite] completar una tarea cuyo aviso ya salió devuelve false y conserva el historial", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    await p.enviarAviso(r, ana);
    assert.equal(await p.cancelarAviso(r.idRecordatorio), false);
    assert.equal(r.enviado, true);
    assert.equal(r.canalUsado, "push");
    assert.equal(r.cancelado, false);
  });

  it("CP-05.3 [inválido] un id no numérico (NaN) devuelve false", async () => {
    const { p } = crear();
    assert.equal(await p.cancelarAviso(Number.NaN), false);
  });
});
