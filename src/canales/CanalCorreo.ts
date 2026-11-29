// Estrategia concreta 3: aviso por correo electrónico.
// Se agregó DESPUÉS del refactor sin tocar el ProgramadorRecordatorios:
// es la prueba de que el componente quedó abierto a extensión.

import type { CanalNotificacion } from "./CanalNotificacion.ts";
import type { Recordatorio, ResultadoEnvio, Usuario } from "../modelos.ts";

export interface ServicioCorreo {
  enviar(para: string, asunto: string, cuerpo: string): Promise<void>;
}

// NC-09: formato mínimo usuario@dominio.ext, sin espacios.
const FORMATO_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class CanalCorreo implements CanalNotificacion {
  readonly nombre = "correo";

  private readonly servicio: ServicioCorreo;

  constructor(servicio: ServicioCorreo) {
    this.servicio = servicio;
  }

  estaDisponible(usuario: Usuario): boolean {
    return FORMATO_CORREO.test(usuario.correo ?? "");
  }

  async enviar(recordatorio: Recordatorio, usuario: Usuario): Promise<ResultadoEnvio> {
    await this.servicio.enviar(usuario.correo!, "Recordatorio de EstudiaFácil", recordatorio.mensaje);
    return { exito: true, canal: this.nombre };
  }
}
