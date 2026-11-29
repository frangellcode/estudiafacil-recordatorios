// Estrategia concreta 1: notificación push con Firebase Cloud Messaging.
// El SDK de Firebase se recibe por constructor (ClienteFCM), así el resto del
// sistema no depende de Firebase y en las pruebas se puede usar un cliente falso.

import type { CanalNotificacion } from "./CanalNotificacion.ts";
import type { Recordatorio, ResultadoEnvio, Usuario } from "../modelos.ts";

export interface ClienteFCM {
  send(mensaje: { token: string; notification: { title: string; body: string } }): Promise<string>;
}

export class CanalPushFCM implements CanalNotificacion {
  readonly nombre = "push-fcm";

  private readonly cliente: ClienteFCM;

  constructor(cliente: ClienteFCM) {
    this.cliente = cliente;
  }

  estaDisponible(usuario: Usuario): boolean {
    return Boolean(usuario.tokenDispositivo?.trim()); // NC-09: un token de solo espacios no sirve
  }

  async enviar(recordatorio: Recordatorio, usuario: Usuario): Promise<ResultadoEnvio> {
    const idMensaje = await this.cliente.send({
      token: usuario.tokenDispositivo!,
      notification: { title: "EstudiaFácil", body: recordatorio.mensaje },
    });
    return { exito: true, canal: this.nombre, detalle: idMensaje };
  }
}
