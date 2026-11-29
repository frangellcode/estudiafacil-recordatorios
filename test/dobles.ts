// Dobles de prueba compartidos por las pruebas unitarias y de integración.
// Sustituyen a PostgreSQL, Firebase Cloud Messaging, la bandeja de avisos locales y el SMTP,
// y además cuentan cuántas veces se llamó cada servicio para poder detectar duplicados.

import type { RepositorioRecordatorios, RepositorioUsuarios } from "../src/ProgramadorRecordatorios.ts";
import type { ClienteFCM } from "../src/canales/CanalPushFCM.ts";
import type { BandejaAvisosLocales } from "../src/canales/CanalNotificacionLocal.ts";
import type { ServicioCorreo } from "../src/canales/CanalCorreo.ts";
import type { CanalNotificacion } from "../src/canales/CanalNotificacion.ts";
import type { Recordatorio, ResultadoEnvio, Usuario } from "../src/modelos.ts";

/** Simula la tabla recordatorios de PostgreSQL (la secuencia de ids vive en la BD). */
export class RepoMemoria implements RepositorioRecordatorios {
  datos = new Map<number, Recordatorio>();
  private secuencia = 0;
  fallarAlGuardar = false;
  escrituras = 0; // Unidad V: cuenta los UPDATE/INSERT para detectar escrituras innecesarias

  async nuevoId() { return ++this.secuencia; }
  async guardar(r: Recordatorio) {
    if (this.fallarAlGuardar) throw new Error("PostgreSQL: conexión perdida");
    this.escrituras++;
    this.datos.set(r.idRecordatorio, r);
  }
  async buscar(id: number) { return this.datos.get(id); }
  async pendientesHasta(f: Date) {
    return [...this.datos.values()]
      .filter(r => !r.enviado && !r.cancelado && r.fechaAviso <= f)
      .sort((a, b) => a.fechaAviso.getTime() - b.fechaAviso.getTime());
  }
}

/** Simula la tabla usuarios. Un id en `idsConError` hace que la consulta falle. */
export class UsuariosMemoria implements RepositorioUsuarios {
  private lista: Usuario[];
  idsConError = new Set<number>();
  constructor(lista: Usuario[]) { this.lista = lista; }
  async buscar(id: number) {
    if (this.idsConError.has(id)) throw new Error(`timeout consultando usuario ${id}`);
    return this.lista.find(u => u.idUsuario === id);
  }
}

/** Firebase falso: registra cada mensaje enviado o falla con 503 si está "caído". */
export class FCMFalso implements ClienteFCM {
  enviados: { token: string; title: string; body: string }[] = [];
  caido = false;
  async send(m: { token: string; notification: { title: string; body: string } }) {
    if (this.caido) throw new Error("FCM no responde (503)");
    this.enviados.push({ token: m.token, ...m.notification });
    return `msg-${this.enviados.length}`;
  }
}

export class BandejaFalsa implements BandejaAvisosLocales {
  avisos: { idUsuario: number; mensaje: string; fecha: Date }[] = [];
  caida = false;
  async agregar(idUsuario: number, mensaje: string, fecha: Date) {
    if (this.caida) throw new Error("bandeja local no disponible");
    this.avisos.push({ idUsuario, mensaje, fecha });
  }
}

export class CorreoFalso implements ServicioCorreo {
  enviados: { para: string; asunto: string; cuerpo: string }[] = [];
  caido = false;
  async enviar(para: string, asunto: string, cuerpo: string) {
    if (this.caido) throw new Error("SMTP 421: servicio no disponible");
    this.enviados.push({ para, asunto, cuerpo });
  }
}

type Comportamiento = "ok" | "error" | "rechaza" | "rechazaSinDetalle";

/** Canal configurable para las pruebas unitarias del contexto (Programador). */
export class CanalEspia implements CanalNotificacion {
  readonly nombre: string;
  llamadas = 0;
  consultasDisponibilidad = 0;
  private disponible: boolean;
  private comportamiento: Comportamiento;
  constructor(nombre: string, disponible = true, comportamiento: Comportamiento = "ok") {
    this.nombre = nombre;
    this.disponible = disponible;
    this.comportamiento = comportamiento;
  }
  estaDisponible(_u: Usuario) { this.consultasDisponibilidad++; return this.disponible; }
  async enviar(_r: Recordatorio, _u: Usuario): Promise<ResultadoEnvio> {
    this.llamadas++;
    if (this.comportamiento === "error") throw new Error(`${this.nombre} lanzó una excepción`);
    if (this.comportamiento === "rechaza") return { exito: false, canal: this.nombre, detalle: "destinatario rechazado" };
    if (this.comportamiento === "rechazaSinDetalle") return { exito: false, canal: this.nombre };
    return { exito: true, canal: this.nombre };
  }
}

// ---------- datos de prueba ----------
export const ana: Usuario = { idUsuario: 1, nombre: "Ana", correo: "ana@correo.com", tokenDispositivo: "tok-ana" };
export const luis: Usuario = { idUsuario: 2, nombre: "Luis", correo: "luis@correo.com" }; // sin permiso de push
export const fechaLimite = new Date("2026-12-04T23:59:00-04:00"); // hora de RD
export const horas = (h: number) => h * 60 * 60 * 1000;
