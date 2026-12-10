// Pruebas de integración: el programador se arma con crearProgramadorRecordatorios() (igual que en
// producción) y se comunica con los tres canales reales, el repositorio de recordatorios, el de
// usuarios y la tarea programada (cron). Solo los servicios externos se reemplazan por dobles.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { crearProgramadorRecordatorios } from "../../src/configuracion.ts";
import { RepoMemoria, UsuariosMemoria, FCMFalso, BandejaFalsa, CorreoFalso, ana, luis, fechaLimite, horas } from "../dobles.ts";

function sistema() {
  const d = {
    fcm: new FCMFalso(), bandeja: new BandejaFalsa(), correo: new CorreoFalso(),
    recordatorios: new RepoMemoria(), usuarios: new UsuariosMemoria([ana, luis]),
  };
  return { ...d, p: crearProgramadorRecordatorios(d) };
}
const totalEntregas = (s: ReturnType<typeof sistema>) =>
  s.fcm.enviados.length + s.bandeja.avisos.length + s.correo.enviados.length;

describe("Integración · Programador + canales + repositorios + cron", () => {
  it("CP-01.I1 registrar tarea → el cron no avisa antes de tiempo y avisa por push a la hora indicada", async () => {
    const s = sistema();
    await s.p.programarAviso(10, 1, "Tarea 3", fechaLimite);
    const antes = await s.p.procesarPendientes(new Date(fechaLimite.getTime() - horas(25)));
    assert.equal(antes.length, 0);
    const aTiempo = await s.p.procesarPendientes(new Date(fechaLimite.getTime() - horas(24)));
    assert.deepEqual(aTiempo.map(r => r.canal), ["push-fcm"]);
    assert.equal(s.fcm.enviados.length, 1);
  });

  it("CP-02.I1 editar la fecha de la tarea → el cron ya no avisa en la fecha vieja y sí en la nueva", async () => {
    const s = sistema();
    const r = await s.p.programarAviso(10, 1, "Tarea 3", fechaLimite);
    const nueva = new Date(fechaLimite.getTime() + horas(72));
    await s.p.reprogramarAviso(r.idRecordatorio, nueva);
    assert.equal((await s.p.procesarPendientes(fechaLimite)).length, 0);
    assert.equal((await s.p.procesarPendientes(nueva)).length, 1);
    assert.equal(totalEntregas(s), 1);
  });

  it("CP-03.I1 eliminar la tarea → ningún servicio externo recibe el aviso", async () => {
    const s = sistema();
    const r = await s.p.programarAviso(10, 1, "Tarea 3", fechaLimite);
    await s.p.cancelarAviso(r.idRecordatorio);
    await s.p.procesarPendientes(fechaLimite);
    assert.equal(totalEntregas(s), 0);
  });

  it("CP-04.I1 Firebase responde 503 → el aviso sale una sola vez por la notificación local (riesgo R3)", async () => {
    const s = sistema();
    s.fcm.caido = true;
    const r = await s.p.programarAviso(10, 1, "Tarea 3", fechaLimite);
    const [res] = await s.p.procesarPendientes(fechaLimite);
    assert.equal(res.canal, "notificacion-local");
    assert.equal(s.bandeja.avisos.length, 1);
    assert.equal(s.correo.enviados.length, 0);
    assert.equal(s.recordatorios.datos.get(r.idRecordatorio)?.canalUsado, "notificacion-local");
  });

  it("CP-04.I2 usuario sin token y bandeja caída → el aviso llega por correo", async () => {
    const s = sistema();
    s.bandeja.caida = true;
    await s.p.programarAviso(10, 2, "Tarea 3", fechaLimite);
    const [res] = await s.p.procesarPendientes(fechaLimite);
    assert.equal(res.canal, "correo");
    assert.deepEqual(s.correo.enviados.map(c => c.para), ["luis@correo.com"]);
  });

  it("CP-04.I3 la BD falla al guardar después de entregar el push → no se envía un duplicado por otro canal", async () => {
    const s = sistema();
    const r = await s.p.programarAviso(10, 1, "Tarea 3", fechaLimite);
    s.recordatorios.fallarAlGuardar = true;
    await s.p.enviarAviso(r, ana);
    assert.equal(s.fcm.enviados.length, 1);
    assert.equal(totalEntregas(s), 1, "el estudiante recibió el mismo aviso más de una vez");
  });

  it("CP-04.I4 en un ciclo del cron, un usuario inexistente o una consulta fallida no detienen los demás avisos", async () => {
    const s = sistema();
    await s.p.programarAviso(10, 99, "Usuario borrado", fechaLimite);
    await s.p.programarAviso(11, 3, "Consulta con timeout", fechaLimite);
    await s.p.programarAviso(12, 1, "Aviso de Ana", fechaLimite);
    s.usuarios.idsConError.add(3);
    const res = await s.p.procesarPendientes(fechaLimite);
    assert.equal(res.length, 3, "cada recordatorio del lote debe tener su resultado");
    assert.equal(res.filter(r => r.exito).length, 1);
    assert.match(res.map(r => r.detalle).join(" "), /99 no encontrado/);
    // Semana VII (A2): con el lote en paralelo, el resultado de cada aviso sigue en su posición.
    assert.equal(res[1].detalle, "recordatorio 2: timeout consultando usuario 3");
    assert.equal(s.fcm.enviados.length, 1);
  });

  it("CP-04.I5 dos instancias del programador sobre la misma BD (reinicio del servidor) no repiten ids", async () => {
    const s = sistema();
    await s.p.programarAviso(10, 1, "Antes del reinicio", fechaLimite);
    const tras = crearProgramadorRecordatorios({ ...s });
    await tras.programarAviso(11, 1, "Después del reinicio", fechaLimite);
    assert.equal(s.recordatorios.datos.size, 2, "un recordatorio sobrescribió a otro");
  });

  it("CP-05.I1 completar una tarea entre dos ciclos del cron → solo se avisan las pendientes", async () => {
    const s = sistema();
    const a = await s.p.programarAviso(10, 1, "Completada", fechaLimite);
    await s.p.programarAviso(11, 1, "Pendiente", fechaLimite);
    await s.p.procesarPendientes(new Date(fechaLimite.getTime() - horas(30)));
    await s.p.cancelarAviso(a.idRecordatorio);
    await s.p.procesarPendientes(fechaLimite);
    assert.deepEqual(s.fcm.enviados.map(m => m.body), ['"Pendiente" vence en 24 horas']);
  });
});
