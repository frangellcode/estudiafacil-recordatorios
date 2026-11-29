// Pruebas unitarias de las estrategias concretas (CP-04 · UC5 Recibir recordatorio).
// Cada canal se prueba solo, con su servicio externo reemplazado por un doble.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CanalPushFCM } from "../../src/canales/CanalPushFCM.ts";
import { CanalNotificacionLocal } from "../../src/canales/CanalNotificacionLocal.ts";
import { CanalCorreo } from "../../src/canales/CanalCorreo.ts";
import { FCMFalso, BandejaFalsa, CorreoFalso, ana } from "../dobles.ts";
import type { Recordatorio } from "../../src/modelos.ts";

const recordatorio: Recordatorio = {
  idRecordatorio: 1, idTarea: 10, idUsuario: 1, tituloTarea: "Tarea", horasAntes: 24,
  fechaAviso: new Date("2026-12-03T23:59:00-04:00"), mensaje: '"Tarea" vence en 24 horas',
  enviado: false, cancelado: false,
};

describe("CP-04 · UC5 Recibir recordatorio → estrategias (canales)", () => {
  it("CP-04.U1 [correcto] CanalPushFCM envía título y cuerpo correctos y devuelve el id del mensaje", async () => {
    const fcm = new FCMFalso();
    const res = await new CanalPushFCM(fcm).enviar(recordatorio, ana);
    assert.deepEqual(fcm.enviados, [{ token: "tok-ana", title: "EstudiaFácil", body: '"Tarea" vence en 24 horas' }]);
    assert.deepEqual(res, { exito: true, canal: "push-fcm", detalle: "msg-1" });
  });

  it("CP-04.U2 [inválido] CanalPushFCM no está disponible con token vacío, de solo espacios o ausente", () => {
    const c = new CanalPushFCM(new FCMFalso());
    assert.equal(c.estaDisponible(ana), true);
    for (const tokenDispositivo of [undefined, "", "   "]) {
      assert.equal(c.estaDisponible({ ...ana, tokenDispositivo }), false, `token=${JSON.stringify(tokenDispositivo)}`);
    }
  });

  it("CP-04.U3 [inválido] CanalPushFCM propaga el error de Firebase para que el programador use el plan B", async () => {
    const fcm = new FCMFalso(); fcm.caido = true;
    await assert.rejects(new CanalPushFCM(fcm).enviar(recordatorio, ana), /503/);
  });

  it("CP-04.U4 [correcto] CanalNotificacionLocal siempre está disponible y guarda el aviso con su fecha", async () => {
    const bandeja = new BandejaFalsa();
    const c = new CanalNotificacionLocal(bandeja);
    assert.equal(c.estaDisponible({ idUsuario: 9, nombre: "Sin datos" }), true);
    await c.enviar(recordatorio, ana);
    assert.deepEqual(bandeja.avisos, [{ idUsuario: 1, mensaje: recordatorio.mensaje, fecha: recordatorio.fechaAviso }]);
  });

  it("CP-04.U5 [correcto] CanalCorreo envía al correo del usuario con el asunto del sistema", async () => {
    const smtp = new CorreoFalso();
    const res = await new CanalCorreo(smtp).enviar(recordatorio, ana);
    assert.deepEqual(smtp.enviados, [{ para: "ana@correo.com", asunto: "Recordatorio de EstudiaFácil", cuerpo: recordatorio.mensaje }]);
    assert.equal(res.canal, "correo");
  });

  it("CP-04.U6 [inválido] CanalCorreo no está disponible con un correo vacío o mal formado", () => {
    const c = new CanalCorreo(new CorreoFalso());
    for (const correo of [undefined, "", "   ", "ana", "ana@", "ana @correo.com"]) {
      assert.equal(c.estaDisponible({ ...ana, correo }), false, `correo=${JSON.stringify(correo)}`);
    }
  });
});
