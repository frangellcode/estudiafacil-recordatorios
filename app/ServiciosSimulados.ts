// Sustitutos de Firebase, la bandeja del teléfono y el correo. Guardan cada mensaje en buzon_simulado
// y se pueden "tumbar" desde la pantalla para ver cómo el componente pasa al siguiente canal.

import type { ClienteFCM } from "../src/canales/CanalPushFCM.ts";
import type { BandejaAvisosLocales } from "../src/canales/CanalNotificacionLocal.ts";
import type { ServicioCorreo } from "../src/canales/CanalCorreo.ts";
import type { BaseDatos } from "./datos/baseDatos.ts";
import type { Reloj } from "./Reloj.ts";

export const CANALES = ["push-fcm", "notificacion-local", "correo"] as const;
export type Canal = (typeof CANALES)[number];
const LATENCIA_MS = 50; // la misma de las mediciones de la asignatura

export class ServiciosSimulados {
  readonly caidos = new Set<Canal>();
  private readonly bd: BaseDatos;
  private readonly reloj: Reloj;
  constructor(bd: BaseDatos, reloj: Reloj) { this.bd = bd; this.reloj = reloj; }

  readonly fcm: ClienteFCM = {
    send: async (m) => { await this.recibir("push-fcm", m.token, m.notification.body); return "simulado"; },
  };
  readonly bandeja: BandejaAvisosLocales = {
    agregar: async (idUsuario, mensaje, fecha) => {
      await this.recibir("notificacion-local", `usuario ${idUsuario}`, mensaje);
      await this.bd.query("INSERT INTO avisos_locales (id_usuario, mensaje, fecha) VALUES ($1, $2, $3)", [idUsuario, mensaje, fecha]);
    },
  };
  readonly correo: ServicioCorreo = {
    enviar: (para, _asunto, cuerpo) => this.recibir("correo", para, cuerpo),
  };

  cambiar(canal: string, caido: boolean): void {
    const conocido = CANALES.find((c) => c === canal);
    if (!conocido) throw new Error(`El canal "${canal}" no existe`);
    if (caido) this.caidos.add(conocido);
    else this.caidos.delete(conocido);
  }

  private async recibir(canal: Canal, destinatario: string, mensaje: string): Promise<void> {
    await new Promise((r) => setTimeout(r, LATENCIA_MS));
    if (this.caidos.has(canal)) throw new Error("servicio no disponible (503)");
    await this.bd.query("INSERT INTO buzon_simulado (canal, destinatario, mensaje, recibido_en) VALUES ($1, $2, $3, $4)",
      [canal, destinatario, mensaje, new Date(this.reloj.ahora())]);
  }
}
