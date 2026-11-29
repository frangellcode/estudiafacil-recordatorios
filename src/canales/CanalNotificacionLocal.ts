// Estrategia concreta 2: plan B del riesgo R3.
// Deja el aviso en una bandeja que la app descarga al sincronizar y muestra como
// notificación local del teléfono, sin depender de Firebase.

import type { CanalNotificacion } from "./CanalNotificacion.ts";
import type { Recordatorio, ResultadoEnvio, Usuario } from "../modelos.ts";

export interface BandejaAvisosLocales {
  agregar(idUsuario: number, mensaje: string, fecha: Date): Promise<void>;
}

export class CanalNotificacionLocal implements CanalNotificacion {
  readonly nombre = "notificacion-local";

  private readonly bandeja: BandejaAvisosLocales;

  constructor(bandeja: BandejaAvisosLocales) {
    this.bandeja = bandeja;
  }

  estaDisponible(_usuario: Usuario): boolean {
    return true; // siempre se puede dejar el aviso en la bandeja
  }

  async enviar(recordatorio: Recordatorio, usuario: Usuario): Promise<ResultadoEnvio> {
    await this.bandeja.agregar(usuario.idUsuario, recordatorio.mensaje, recordatorio.fechaAviso);
    return { exito: true, canal: this.nombre };
  }
}
