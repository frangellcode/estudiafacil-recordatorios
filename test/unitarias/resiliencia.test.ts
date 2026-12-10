// Semana VII · Cambio evolutivo A2 del plan de la Unidad IV: concurrencia limitada, timeout y circuit breaker.
// MT-06: el ciclo del cron no se bloquea por un servicio lento o caído y aprovecha la espera de la red.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ProgramadorRecordatorios, CONCURRENCIA, TIMEOUT_MS } from "../../src/ProgramadorRecordatorios.ts";
import { CircuitBreaker, FALLOS_PARA_ABRIR, PAUSA_MS } from "../../src/resiliencia/CircuitBreaker.ts";
import { conTimeout } from "../../src/resiliencia/conTimeout.ts";
import type { CanalNotificacion } from "../../src/canales/CanalNotificacion.ts";
import type { Recordatorio, ResultadoEnvio, Usuario } from "../../src/modelos.ts";
import { RepoMemoria, UsuariosMemoria, CanalEspia, ana, fechaLimite } from "../dobles.ts";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const despues = new Date(fechaLimite.getTime() + 1);

/** Canal con latencia que mide cuántos envíos tiene en vuelo a la vez. */
class CanalLento implements CanalNotificacion {
  readonly nombre: string;
  enVuelo = 0;
  maxEnVuelo = 0;
  llamadas = 0;
  private ms: number;
  falla: boolean;
  constructor(nombre: string, ms: number, falla = false) { this.nombre = nombre; this.ms = ms; this.falla = falla; }
  estaDisponible(_u: Usuario) { return true; }
  async enviar(_r: Recordatorio, _u: Usuario): Promise<ResultadoEnvio> {
    this.llamadas++;
    this.enVuelo++;
    this.maxEnVuelo = Math.max(this.maxEnVuelo, this.enVuelo);
    await esperar(this.ms);
    this.enVuelo--;
    if (this.falla) throw new Error(`${this.nombre} 503`);
    return { exito: true, canal: this.nombre };
  }
}

async function crear(canales: CanalNotificacion[], n: number, opciones = {}) {
  const repo = new RepoMemoria();
  const p = new ProgramadorRecordatorios(canales, repo, new UsuariosMemoria([ana]), opciones);
  for (let i = 0; i < n; i++) await p.programarAviso(100 + i, 1, `Tarea ${i}`, fechaLimite);
  return { p, repo };
}

describe("MT-06 · A2: concurrencia, timeout y circuit breaker", () => {
  it("MT-06.1 procesa hasta 10 avisos a la vez y nunca más", async () => {
    const canal = new CanalLento("push", 10);
    const { p } = await crear([canal], 35);
    const res = await p.procesarPendientes(despues);
    assert.equal(CONCURRENCIA, 10);
    assert.equal(canal.maxEnVuelo, 10);
    assert.equal(res.filter((r) => r.exito).length, 35);
  });

  it("MT-06.2 los resultados conservan el orden del lote y un fallo no detiene a los demás (NC-07)", async () => {
    const usuarios = new UsuariosMemoria([ana]);
    const repo = new RepoMemoria();
    const p = new ProgramadorRecordatorios([new CanalLento("push", 5)], repo, usuarios);
    await p.programarAviso(1, 1, "A", fechaLimite);
    await p.programarAviso(2, 99, "B", fechaLimite);  // usuario inexistente
    await p.programarAviso(3, 1, "C", fechaLimite);
    const res = await p.procesarPendientes(despues);
    assert.deepEqual(res.map((r) => r.exito), [true, false, true]);
    assert.equal(res[1].detalle, "usuario 99 no encontrado");
  });

  it("MT-06.3 un canal que no responde a tiempo cuenta como fallo y el aviso pasa al siguiente", async () => {
    const lento = new CanalLento("push", 200);
    const { p } = await crear([lento, new CanalEspia("local")], 1, { timeoutMs: 20 });
    const t0 = Date.now();
    const [res] = await p.procesarPendientes(despues);
    assert.equal(res.canal, "local");
    assert.ok(Date.now() - t0 < 150, "no esperó al canal lento");
    assert.equal(TIMEOUT_MS, 3000);
  });

  it("MT-06.4 tras 5 fallos seguidos de Firebase el circuito se abre y no se le llama durante 60 s", async () => {
    let ahora = 0;
    const fcm = new CanalLento("push", 0, true);
    const local = new CanalEspia("local");
    const { p } = await crear([fcm, local], 8, { concurrencia: 1, reloj: () => ahora });
    const res = await p.procesarPendientes(despues);
    assert.equal(fcm.llamadas, FALLOS_PARA_ABRIR);   // los avisos 6, 7 y 8 no llamaron a FCM
    assert.equal(local.llamadas, 8);                 // pero todos salieron por el plan B
    assert.equal(res[7].canal, "local");
    ahora = PAUSA_MS - 1;
    await p.programarAviso(200, 1, "Otra", fechaLimite);
    await p.procesarPendientes(despues);
    assert.equal(fcm.llamadas, FALLOS_PARA_ABRIR);   // sigue abierto
  });

  it("MT-06.5 al terminar la pausa deja pasar un intento: si responde, el circuito se cierra", async () => {
    let ahora = 0;
    const cb = new CircuitBreaker(() => ahora);
    for (let i = 0; i < FALLOS_PARA_ABRIR - 1; i++) cb.fallo();
    assert.equal(cb.permite(), true);                // 4 fallos: todavía cerrado
    cb.fallo();
    assert.equal(cb.permite(), false);               // 5.º fallo: abierto
    ahora = PAUSA_MS;
    assert.equal(cb.permite(), true);                // semiabierto
    cb.fallo();
    assert.equal(cb.permite(), false);               // falló otra vez: nueva pausa completa
    ahora = 2 * PAUSA_MS;
    cb.exito();
    for (let i = 0; i < FALLOS_PARA_ABRIR - 1; i++) cb.fallo();
    assert.equal(cb.permite(), true);                // el éxito reinició la cuenta
  });

  it("MT-06.6 un rechazo del destinatario no es una falla del servicio y no abre el circuito", async () => {
    const rechaza = new CanalEspia("push", true, "rechaza");
    const { p } = await crear([rechaza, new CanalEspia("local")], 7, { concurrencia: 1 });
    await p.procesarPendientes(despues);
    assert.equal(rechaza.llamadas, 7);
  });

  it("MT-06.7 conTimeout devuelve el valor si llega a tiempo y libera el temporizador", async () => {
    assert.equal(await conTimeout(Promise.resolve(42), 1000), 42);
    await assert.rejects(conTimeout(esperar(100), 10), /sin respuesta en 10 ms/);
  });

  it("MT-06.9 una entrega exitosa reinicia la cuenta: 4 fallos, un éxito y 4 fallos no abren el circuito", async () => {
    const fcm = new CanalLento("push", 0, true);
    const { p } = await crear([fcm, new CanalEspia("local")], 0, { concurrencia: 1, reloj: () => 0 });
    const ciclo = async (falla: boolean, n: number) => {
      fcm.falla = falla;
      for (let i = 0; i < n; i++) await p.programarAviso(300 + i, 1, `T${i}`, fechaLimite);
      await p.procesarPendientes(despues);
    };
    await ciclo(true, 4);
    await ciclo(false, 1);
    await ciclo(true, 4);
    await ciclo(true, 1);
    assert.equal(fcm.llamadas, 10); // ningún aviso se saltó a Firebase
  });

  it("MT-06.8 sin reloj explícito el circuito usa la hora del sistema", () => {
    const cb = new CircuitBreaker();
    for (let i = 0; i < FALLOS_PARA_ABRIR; i++) cb.fallo();
    assert.equal(cb.permite(), false);
  });
});
