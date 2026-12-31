// Trabajo final · NC-11 y A7, encontrados al validar la v0.3.1.
// MT-08: un aviso no se pierde si el proceso se cae a mitad del envío, y el de un usuario eliminado
// deja de tomarse.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ProgramadorRecordatorios, LOTE_MAX, RESERVA_MS } from "../../src/ProgramadorRecordatorios.ts";
import { RepoMemoria, UsuariosMemoria, CanalEspia, ana, fechaLimite } from "../dobles.ts";

const despues = new Date(fechaLimite.getTime() + 1);
const enMin = (m: number) => new Date(despues.getTime() + m * 60_000);

async function escenario(idUsuario = 1) {
  const repo = new RepoMemoria();
  const canal = new CanalEspia("push");
  const nuevoProceso = () => new ProgramadorRecordatorios([canal], repo, new UsuariosMemoria([ana]));
  const r = await nuevoProceso().programarAviso(10, idUsuario, "Tarea 3", fechaLimite);
  /** Un ciclo que reserva y registra el aviso, y se cae antes de entregarlo. */
  const caerse = async (cuando: Date) => {
    await repo.reservarPendientes(cuando, LOTE_MAX, new Date(cuando.getTime() + RESERVA_MS));
    await repo.registrarEnvio(r, cuando, new Date(cuando.getTime() - RESERVA_MS));
  };
  return { repo, canal, r, nuevoProceso, caerse };
}

describe("MT-08 · NC-11: envío interrumpido, y A7: usuario eliminado", () => {
  it("MT-08.1 si el proceso se cae entre el registro y la entrega, el aviso sale al vencer la reserva", async () => {
    const { canal, r, nuevoProceso, caerse } = await escenario();
    await caerse(despues);
    const p = nuevoProceso();
    assert.equal((await p.procesarPendientes(enMin(4))).length, 0); // todavía podría estar en curso
    const [res] = await p.procesarPendientes(enMin(5));
    assert.equal(res.exito, true);
    assert.equal(canal.llamadas, 1);
    assert.equal(r.enviado, true);
  });

  it("MT-08.2 dos procesos que retoman el mismo aviso lo entregan una sola vez", async () => {
    const { canal, nuevoProceso, caerse } = await escenario();
    await caerse(despues);
    await Promise.all([nuevoProceso().procesarPendientes(enMin(5)), nuevoProceso().procesarPendientes(enMin(5))]);
    assert.equal(canal.llamadas, 1);
  });

  it("MT-08.3 un registro reciente no se retoma aunque la reserva ya no proteja el aviso", async () => {
    const { canal, r, nuevoProceso, caerse } = await escenario();
    await caerse(despues);
    const res = await nuevoProceso().enviarAviso(r, ana, enMin(4));
    assert.equal(res.detalle, "otro ciclo ya está enviando este aviso");
    assert.equal(canal.llamadas, 0);
  });

  it("MT-08.4 después de completar un guardado pendiente, reactivar el mismo aviso lo vuelve a enviar", async () => {
    const { repo, canal, r, nuevoProceso } = await escenario();
    const p = nuevoProceso();
    repo.fallarAlGuardar = true;
    await p.procesarPendientes(despues);
    repo.fallarAlGuardar = false;
    r.enviado = false;                       // lo que quedó en la BD
    await p.procesarPendientes(enMin(5));    // solo completa el guardado
    assert.equal(canal.llamadas, 1);
    await p.reprogramarAviso(r.idRecordatorio, fechaLimite); // misma fecha: el estudiante lo pide otra vez
    await p.procesarPendientes(enMin(10));
    assert.equal(canal.llamadas, 2);
  });

  it("MT-08.5 el aviso de un usuario eliminado se cancela en el primer ciclo y no se vuelve a tomar", async () => {
    const { repo, canal, r, nuevoProceso } = await escenario(99);
    const p = nuevoProceso();
    const escrituras = repo.escrituras;
    const [res] = await p.procesarPendientes(despues);
    assert.equal(res.detalle, "usuario 99 no encontrado");
    assert.equal(r.cancelado, true);
    assert.equal(repo.escrituras, escrituras + 1); // la cancelación llega a la BD
    assert.equal((await p.procesarPendientes(enMin(6))).length, 0);
    assert.equal(canal.llamadas, 0);
  });
});
