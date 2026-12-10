// Punto de ensamblaje: aquí (y solo aquí) se decide qué canales se usan y en qué orden.
// Cambiar la prioridad o quitar un canal es editar esta lista, no el Programador.

import { ProgramadorRecordatorios } from "./ProgramadorRecordatorios.ts";
import type { OpcionesProgramador, RepositorioRecordatorios, RepositorioUsuarios } from "./ProgramadorRecordatorios.ts";
import { CanalPushFCM } from "./canales/CanalPushFCM.ts";
import type { ClienteFCM } from "./canales/CanalPushFCM.ts";
import { CanalNotificacionLocal } from "./canales/CanalNotificacionLocal.ts";
import type { BandejaAvisosLocales } from "./canales/CanalNotificacionLocal.ts";
import { CanalCorreo } from "./canales/CanalCorreo.ts";
import type { ServicioCorreo } from "./canales/CanalCorreo.ts";

export interface Dependencias {
  fcm: ClienteFCM;                 // getMessaging() de firebase-admin en producción
  bandeja: BandejaAvisosLocales;   // tabla avisos_locales en PostgreSQL
  correo: ServicioCorreo;          // cliente SMTP
  recordatorios: RepositorioRecordatorios;
  usuarios: RepositorioUsuarios;
}

/** Semana VII (A2): `opciones` cambia la concurrencia o el timeout; por defecto 10 y 3 s. */
export function crearProgramadorRecordatorios(d: Dependencias, opciones?: OpcionesProgramador): ProgramadorRecordatorios {
  const canales = [
    new CanalPushFCM(d.fcm),             // 1.º preferido
    new CanalNotificacionLocal(d.bandeja), // 2.º plan B del riesgo R3
    new CanalCorreo(d.correo),           // 3.º respaldo final
  ];
  return new ProgramadorRecordatorios(canales, d.recordatorios, d.usuarios, opciones);
}
