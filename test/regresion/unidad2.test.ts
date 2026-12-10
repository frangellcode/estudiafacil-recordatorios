import { test } from "node:test";
import assert from "node:assert/strict";

import { ProgramadorRecordatorios } from "../../src/ProgramadorRecordatorios.ts";
import type { RepositorioRecordatorios, RepositorioUsuarios } from "../../src/ProgramadorRecordatorios.ts";
import { CanalPushFCM } from "../../src/canales/CanalPushFCM.ts";
import type { ClienteFCM } from "../../src/canales/CanalPushFCM.ts";
import { CanalNotificacionLocal } from "../../src/canales/CanalNotificacionLocal.ts";
import { CanalCorreo } from "../../src/canales/CanalCorreo.ts";
import type { Recordatorio, Usuario } from "../../src/modelos.ts";

// ---------- dobles de prueba (sustituyen a Firebase, SMTP y PostgreSQL) ----------
class RepoMemoria implements RepositorioRecordatorios {
  datos = new Map<number, Recordatorio>();
  private secuencia = 0;
  async nuevoId() { return ++this.secuencia; } // agregado en la v0.2.1 (NC-08)
  async guardar(r: Recordatorio) { this.datos.set(r.idRecordatorio, r); }
  async buscar(id: number) { return this.datos.get(id); }
  // Semana VII (A1): la interfaz cambió de pendientesHasta() a reservarPendientes() + envios.
  async reservarPendientes(f: Date) {
    return [...this.datos.values()].filter(r => !r.enviado && !r.cancelado && r.fechaAviso <= f);
  }
  async registrarEnvio() { return true; }
  async anularEnvio() {}
}
const ana: Usuario = { idUsuario: 1, nombre: "Ana", correo: "ana@correo.com", tokenDispositivo: "tok-123" };
const usuarios: RepositorioUsuarios = { buscar: async id => (id === 1 ? ana : undefined) };

const fcmOk: ClienteFCM = { send: async () => "msg-001" };
const fcmCaido: ClienteFCM = { send: async () => { throw new Error("FCM no responde (503)"); } };
const bandeja = () => { const avisos: string[] = []; return { avisos, agregar: async (_: number, m: string) => { avisos.push(m); } }; };
const fechaLimite = new Date("2026-11-25T23:59:00");

// ---------- pruebas ----------
test("programarAviso calcula la fecha 24 horas antes de la entrega", async () => {
  const p = new ProgramadorRecordatorios([new CanalPushFCM(fcmOk)], new RepoMemoria(), usuarios);
  const r = await p.programarAviso(10, 1, "Tarea 2 Ing. Software II", fechaLimite);
  assert.equal(r.fechaAviso.toISOString(), new Date("2026-11-24T23:59:00").toISOString());
});

test("usa push FCM cuando el usuario tiene token", async () => {
  const p = new ProgramadorRecordatorios([new CanalPushFCM(fcmOk), new CanalNotificacionLocal(bandeja())], new RepoMemoria(), usuarios);
  const r = await p.programarAviso(10, 1, "Tarea 2", fechaLimite);
  const res = await p.enviarAviso(r, ana);
  assert.equal(res.canal, "push-fcm");
  assert.equal(r.enviado, true);
});

test("si Firebase falla pasa al plan B (notificación local) - riesgo R3", async () => {
  const b = bandeja();
  const p = new ProgramadorRecordatorios([new CanalPushFCM(fcmCaido), new CanalNotificacionLocal(b)], new RepoMemoria(), usuarios);
  const r = await p.programarAviso(10, 1, "Tarea 2", fechaLimite);
  const res = await p.enviarAviso(r, ana);
  assert.equal(res.canal, "notificacion-local");
  assert.equal(b.avisos.length, 1);
});

test("se agrega el canal de correo sin modificar el Programador", async () => {
  const enviados: string[] = [];
  const correo = new CanalCorreo({ enviar: async (para) => { enviados.push(para); } });
  const sinToken: Usuario = { ...ana, tokenDispositivo: undefined };
  const p = new ProgramadorRecordatorios([new CanalPushFCM(fcmOk), correo], new RepoMemoria(), usuarios);
  const r = await p.programarAviso(10, 1, "Tarea 2", fechaLimite);
  const res = await p.enviarAviso(r, sinToken);
  assert.equal(res.canal, "correo");
  assert.deepEqual(enviados, ["ana@correo.com"]);
});

test("si ningún canal funciona el aviso queda pendiente para reintento", async () => {
  const p = new ProgramadorRecordatorios([new CanalPushFCM(fcmCaido)], new RepoMemoria(), usuarios);
  const r = await p.programarAviso(10, 1, "Tarea 2", fechaLimite);
  const res = await p.enviarAviso(r, ana);
  assert.equal(res.exito, false);
  assert.equal(r.enviado, false);
});

test("procesarPendientes solo envía los vencidos y no los cancelados (RF-04)", async () => {
  const repo = new RepoMemoria();
  const p = new ProgramadorRecordatorios([new CanalPushFCM(fcmOk)], repo, usuarios);
  const vencido = await p.programarAviso(10, 1, "Vencido", fechaLimite);
  const cancelado = await p.programarAviso(11, 1, "Cancelado", fechaLimite);
  await p.programarAviso(12, 1, "Futuro", new Date("2026-12-20T23:59:00"));
  await p.cancelarAviso(cancelado.idRecordatorio);
  const res = await p.procesarPendientes(new Date("2026-11-25T08:00:00"));
  assert.equal(res.length, 1);
  assert.equal(vencido.enviado, true);
  assert.equal(cancelado.enviado, false);
});
