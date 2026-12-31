// Semana VII · Cambio evolutivo A1 del plan de la Unidad IV: reserva del lote y registro de envíos.
// MT-05: dos ciclos del cron que se solapan no envían el mismo aviso dos veces (meta: 0 duplicados).

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ProgramadorRecordatorios, RESERVA_MS, LOTE_MAX } from "../../src/ProgramadorRecordatorios.ts";
import { RepoMemoria, UsuariosMemoria, CanalEspia, ana, fechaLimite } from "../dobles.ts";

const MINUTO = 60_000;
const despues = new Date(fechaLimite.getTime() + 1);
const enMin = (m: number) => new Date(despues.getTime() + m * MINUTO);

async function escenario(n: number, canal = new CanalEspia("push")) {
  const repo = new RepoMemoria();
  const p = new ProgramadorRecordatorios([canal], repo, new UsuariosMemoria([ana]));
  for (let i = 0; i < n; i++) await p.programarAviso(100 + i, 1, `Tarea ${i}`, fechaLimite);
  return { p, repo, canal };
}

describe("MT-05 · A1: reserva del lote y registro de envíos", () => {
  it("MT-05.1 dos ciclos solapados reparten el lote: cada aviso sale una sola vez", async () => {
    const { p, canal } = await escenario(40);
    const [c1, c2] = await Promise.all([p.procesarPendientes(despues), p.procesarPendientes(despues)]);
    assert.equal(c1.length + c2.length, 40); // ningún aviso lo procesan los dos ciclos
    assert.equal(canal.llamadas, 40);         // 0 duplicados
    assert.ok([...c1, ...c2].every((r) => r.exito));
  });

  it("MT-05.2 si el proceso muere con el lote reservado, nadie lo toca hasta que vence la reserva", async () => {
    const { p, repo, canal } = await escenario(3);
    await repo.reservarPendientes(despues, LOTE_MAX, new Date(despues.getTime() + RESERVA_MS)); // ciclo que se cayó
    assert.equal((await p.procesarPendientes(enMin(1))).length, 0);
    assert.equal((await p.procesarPendientes(enMin(4))).length, 0);
    assert.equal((await p.procesarPendientes(enMin(6))).length, 3); // reserva vencida: se recuperan
    assert.equal(canal.llamadas, 3);
  });

  it("MT-05.3 el ciclo reserva su lote por 5 minutos", async () => {
    const { p, repo } = await escenario(1);
    const [r] = [...repo.datos.values()];
    // Un ciclo que toma el aviso y no llega a enviarlo (aquí, porque falla la consulta del usuario).
    const usuarios = new UsuariosMemoria([ana]);
    usuarios.idsConError.add(1);
    const otro = new ProgramadorRecordatorios([new CanalEspia("push")], repo, usuarios);
    await otro.procesarPendientes(despues);
    assert.equal(r.reservadoHasta?.getTime(), despues.getTime() + 5 * MINUTO);
    assert.equal((await p.procesarPendientes(enMin(1))).length, 0);
  });

  it("MT-05.4 la tabla envios impide un segundo envío aunque la reserva ya no proteja el aviso", async () => {
    const { p, repo, canal } = await escenario(1);
    const [r] = [...repo.datos.values()];
    const [a, b] = await Promise.all([p.enviarAviso(r, ana), p.enviarAviso(r, ana)]);
    assert.deepEqual(a, { exito: true, canal: "push" });
    assert.deepEqual(b, { exito: false, canal: "ninguno", detalle: "otro ciclo ya está enviando este aviso" });
    assert.equal(canal.llamadas, 1);
  });

  it("MT-05.5 si la BD falla después de entregar (NC-06), el aviso no se repite al vencer la reserva", async () => {
    const { p, repo, canal } = await escenario(1);
    repo.fallarAlGuardar = true;
    await p.procesarPendientes(despues);       // entregado, pero enviado = true no se guardó
    repo.fallarAlGuardar = false;
    const [r] = [...repo.datos.values()];
    r.enviado = false;                          // lo que quedó en la BD
    const [res] = await p.procesarPendientes(enMin(6));
    assert.equal(res.exito, true);
    assert.equal(r.enviado, true);              // NC-11: ahora se completa el guardado que faltaba
    assert.equal(canal.llamadas, 1);            // sin repetir el envío
  });

  it("MT-05.6 un intento fallido libera la reserva y el registro de envios para el próximo ciclo", async () => {
    const canal = new CanalEspia("push", true, "error");
    const { p, repo } = await escenario(1, canal);
    const [r] = [...repo.datos.values()];
    await p.procesarPendientes(despues);
    assert.equal(r.reservadoHasta?.getTime(), despues.getTime() + 30_000); // A6: antes quedaba en undefined
    assert.equal(repo.envios.size, 0);
    await p.procesarPendientes(enMin(1));       // el siguiente minuto lo reintenta (A5)
    assert.equal(canal.llamadas, 2);
  });

  it("MT-05.7 reprogramar cambia la fecha del aviso y permite un envío nuevo", async () => {
    const { p, repo, canal } = await escenario(1);
    const [r] = [...repo.datos.values()];
    await p.procesarPendientes(despues);
    const nuevaFecha = new Date(fechaLimite.getTime() + 48 * 60 * MINUTO);
    await p.reprogramarAviso(r.idRecordatorio, nuevaFecha);
    await p.procesarPendientes(nuevaFecha);
    assert.equal(canal.llamadas, 2);
    assert.equal(repo.envios.size, 2); // un registro por cada fecha de aviso
  });

  it("MT-05.8 reprogramar libera la reserva: si la nueva fecha ya venció, sale en el siguiente ciclo", async () => {
    const { p, repo, canal } = await escenario(1);
    const [r] = [...repo.datos.values()];
    await p.procesarPendientes(despues);                      // enviado; reservado hasta +5 min
    const adelantada = new Date(despues.getTime() + 2 * 60 * MINUTO); // entrega en 2 h, aviso 24 h antes: ya venció
    await p.reprogramarAviso(r.idRecordatorio, adelantada);
    assert.equal(r.reservadoHasta, undefined);
    assert.equal((await p.procesarPendientes(enMin(1))).length, 1);
    assert.equal(canal.llamadas, 2);
  });
});
