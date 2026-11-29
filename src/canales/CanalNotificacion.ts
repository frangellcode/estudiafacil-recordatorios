// Estrategia (patrón Strategy): contrato común para cualquier forma de avisar al estudiante.
// El Programador de Recordatorios solo conoce esta interfaz, nunca una clase concreta.

import type { Recordatorio, ResultadoEnvio, Usuario } from "../modelos.ts";

export interface CanalNotificacion {
  readonly nombre: string;
  /** Indica si el canal puede usarse con este usuario (token, correo, permisos...). */
  estaDisponible(usuario: Usuario): boolean;
  /** Entrega el aviso. Lanza un error si el servicio externo falla. */
  enviar(recordatorio: Recordatorio, usuario: Usuario): Promise<ResultadoEnvio>;
}
