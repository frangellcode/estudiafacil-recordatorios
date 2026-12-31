// Contexto del patrón Strategy.
// Programa, reprograma, cancela y envía los recordatorios (RF-03 y RF-04) delegando la entrega
// en una lista ordenada de canales. Si un canal falla o no aplica, pasa al siguiente.

import type { CanalNotificacion } from "./canales/CanalNotificacion.ts";
import type { Recordatorio, ResultadoEnvio, Usuario } from "./modelos.ts";
import { CircuitBreaker } from "./resiliencia/CircuitBreaker.ts";
import { conTimeout } from "./resiliencia/conTimeout.ts";

export interface RepositorioRecordatorios {
  /** NC-08: el id lo da la secuencia de la BD (SERIAL), no un contador en memoria. */
  nuevoId(): Promise<number>;
  guardar(r: Recordatorio): Promise<void>;
  buscar(idRecordatorio: number): Promise<Recordatorio | undefined>;
  /**
   * Semana VII (A1): toma de forma atómica hasta `limite` avisos vencidos, no agotados y sin
   * reserva vigente, y les pone `reservadoHasta`. Dos ciclos del cron solapados nunca reciben
   * el mismo aviso. En PostgreSQL es un UPDATE sobre un SELECT ... FOR UPDATE SKIP LOCKED
   * (bd/migraciones/001_a1_reserva_y_envios.sql). Reemplaza a pendientesHasta().
   */
  reservarPendientes(ahora: Date, limite: number, reservaHasta: Date): Promise<Recordatorio[]>;
  /**
   * A1: INSERT en envios con UNIQUE (id_recordatorio, fecha_aviso); false si ya existía.
   * NC-11: un registro con fecha `abandonadoDesde` o anterior quedó de un proceso que se cayó sin
   * entregar; se retoma (se actualiza a `ahora`) y devuelve true.
   */
  registrarEnvio(r: Recordatorio, ahora: Date, abandonadoDesde: Date): Promise<boolean>;
  /** A1: borra ese registro de envios cuando ningún canal entregó, para poder reintentar. */
  anularEnvio(r: Recordatorio): Promise<void>;
}

export interface RepositorioUsuarios {
  buscar(idUsuario: number): Promise<Usuario | undefined>;
}

const MS_POR_HORA = 60 * 60 * 1000;
export const HORAS_ANTES_MAX = 168; // una semana
/** Semana VI (A5): después de 5 ciclos sin entrega, el aviso deja de reintentarse. */
export const MAX_INTENTOS = 5;
/** Semana VII (A1): avisos que toma un ciclo del cron y cuánto dura su reserva. */
export const LOTE_MAX = 500;
export const RESERVA_MS = 5 * 60 * 1000;
/**
 * Semana VIII (A6): el ciclo toma lotes hasta vaciar la cola, pero no empieza otro después de 45 s,
 * para terminar antes del siguiente minuto. Un aviso que falla espera 30 s: no se reintenta en el
 * mismo ciclo (gastaría sus 5 intentos en segundos), sino en el próximo.
 */
export const PRESUPUESTO_MS = 45_000;
export const ESPERA_REINTENTO_MS = 30_000;
/** Semana VII (A2): avisos en vuelo a la vez y espera máxima por canal. */
export const CONCURRENCIA = 10;
export const TIMEOUT_MS = 3_000;

export interface OpcionesProgramador {
  concurrencia?: number;
  timeoutMs?: number;
  reloj?: () => number; // para el circuit breaker y el presupuesto del ciclo; las pruebas usan un reloj falso
}

const mensajeError = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * NC-01: valida los datos antes de crear o reprogramar un aviso.
 * Unidad V (A3): la condición compuesta se descompuso en una regla por dato.
 */
function validarDatos(tituloTarea: string, fechaLimite: Date, horasAntes: number): void {
  validarTitulo(tituloTarea);
  validarFecha(fechaLimite);
  validarHoras(horasAntes);
}

function validarTitulo(tituloTarea: string): void {
  if (typeof tituloTarea !== "string" || tituloTarea.trim() === "") {
    throw new Error("El título de la tarea es obligatorio");
  }
}

function validarFecha(fechaLimite: Date): void {
  if (!(fechaLimite instanceof Date) || Number.isNaN(fechaLimite.getTime())) {
    throw new Error("La fecha límite no es una fecha válida");
  }
}

function validarHoras(horasAntes: number): void {
  if (!Number.isInteger(horasAntes) || horasAntes < 1 || horasAntes > HORAS_ANTES_MAX) {
    throw new Error(`Las horas de anticipación deben ser un entero entre 1 y ${HORAS_ANTES_MAX}`);
  }
}

/** NC-02: "1 hora" en singular. */
const armarMensaje = (titulo: string, horas: number) =>
  `"${titulo.trim()}" vence en ${horas} ${horas === 1 ? "hora" : "horas"}`;

/** Resultado de un aviso que no salió por ningún canal. */
const sinEnvio = (detalle: string): ResultadoEnvio => ({ exito: false, canal: "ninguno", detalle });

/** NC-05 y A5: motivo por el que un aviso no debe salir, o undefined si se puede enviar. */
function motivoBloqueo(r: Recordatorio): string | undefined {
  if (r.cancelado) return "recordatorio cancelado";
  if (r.enviado) return "recordatorio ya enviado";
  if ((r.intentos ?? 0) >= MAX_INTENTOS) return `se agotaron los ${MAX_INTENTOS} intentos de envío`;
  return undefined;
}

interface Entrega { canal: CanalNotificacion; resultado: ResultadoEnvio }

/** Lo que dejó el recorrido por los canales: la entrega (si la hubo) y los fallos previos. */
interface Recorrido {
  entrega?: Entrega;
  fallos: string[];
}

/** Identifica un aviso igual que la clave UNIQUE de envios. */
const claveAviso = (r: Recordatorio) => `${r.idRecordatorio}|${r.fechaAviso.getTime()}`;

export class ProgramadorRecordatorios {
  private readonly canales: CanalNotificacion[]; // orden = prioridad
  private readonly recordatorios: RepositorioRecordatorios;
  private readonly usuarios: RepositorioUsuarios;
  private readonly concurrencia: number;
  private readonly timeoutMs: number;
  private readonly reloj: () => number;
  private readonly circuitos: Map<CanalNotificacion, CircuitBreaker>; // A2: uno por canal
  /** NC-06 y NC-11: avisos entregados cuyo estado no se pudo guardar; solo falta guardarlos. */
  private readonly entregadosSinGuardar = new Map<string, Entrega>();

  constructor(
    canales: CanalNotificacion[],
    recordatorios: RepositorioRecordatorios,
    usuarios: RepositorioUsuarios,
    opciones: OpcionesProgramador = {},
  ) {
    if (canales.length === 0) throw new Error("Se necesita al menos un canal de notificación");
    this.canales = canales;
    this.recordatorios = recordatorios;
    this.usuarios = usuarios;
    this.concurrencia = opciones.concurrencia ?? CONCURRENCIA;
    this.timeoutMs = opciones.timeoutMs ?? TIMEOUT_MS;
    this.reloj = opciones.reloj ?? Date.now;
    this.circuitos = new Map(canales.map((c) => [c, new CircuitBreaker(this.reloj)]));
  }

  /** RF-03 / UC1: crea el recordatorio X horas antes de la fecha límite de la tarea. */
  async programarAviso(
    idTarea: number, idUsuario: number, tituloTarea: string,
    fechaLimite: Date, horasAntes = 24,
  ): Promise<Recordatorio> {
    validarDatos(tituloTarea, fechaLimite, horasAntes);
    const recordatorio: Recordatorio = {
      idRecordatorio: await this.recordatorios.nuevoId(),
      idTarea,
      idUsuario,
      tituloTarea: tituloTarea.trim(),
      horasAntes,
      fechaAviso: new Date(fechaLimite.getTime() - horasAntes * MS_POR_HORA),
      mensaje: armarMensaje(tituloTarea, horasAntes),
      enviado: false,
      cancelado: false,
    };
    await this.recordatorios.guardar(recordatorio);
    return recordatorio;
  }

  /** RF-04 / UC3 (NC-03): al editar la tarea se recalcula su aviso y vuelve a quedar pendiente. */
  async reprogramarAviso(
    idRecordatorio: number, nuevaFechaLimite: Date, horasAntes?: number,
  ): Promise<Recordatorio> {
    const r = await this.recordatorios.buscar(idRecordatorio);
    if (!r) throw new Error(`El recordatorio ${idRecordatorio} no existe`);
    if (r.cancelado) throw new Error(`El recordatorio ${idRecordatorio} está cancelado`);
    const horas = horasAntes ?? r.horasAntes;
    validarDatos(r.tituloTarea, nuevaFechaLimite, horas);

    r.horasAntes = horas;
    r.fechaAviso = new Date(nuevaFechaLimite.getTime() - horas * MS_POR_HORA);
    r.mensaje = armarMensaje(r.tituloTarea, horas);
    r.enviado = false;
    r.canalUsado = undefined;
    r.intentos = 0; // A5: la tarea cambió, el aviso vuelve a tener sus 5 intentos
    r.reservadoHasta = undefined; // A1 (revisión PR #3): el aviso nuevo no hereda la reserva del anterior
    await this.recordatorios.guardar(r);
    return r;
  }

  /**
   * RF-04 / UC4 y UC8: al eliminar o completar una tarea se cancela su aviso.
   * NC-04: devuelve true si el aviso queda cancelado y false si no existe o ya se había enviado.
   */
  async cancelarAviso(idRecordatorio: number): Promise<boolean> {
    if (!Number.isInteger(idRecordatorio)) return false;
    const r = await this.recordatorios.buscar(idRecordatorio);
    if (!r || r.enviado) return false;
    if (r.cancelado) return true;
    r.cancelado = true;
    await this.recordatorios.guardar(r);
    return true;
  }

  /**
   * UC5: envía el aviso por el primer canal que lo entregue.
   * Unidad V (A3): se extrajeron motivoBloqueo(), recorrerCanales(), intentarCanal() y
   * registrarEntrega(); el comportamiento es el mismo de la v0.2.1 (pruebas MT-01).
   * `ciclo` es la hora del ciclo del cron que lo envía.
   */
  async enviarAviso(recordatorio: Recordatorio, usuario: Usuario, ciclo = new Date(this.reloj())): Promise<ResultadoEnvio> {
    const bloqueo = motivoBloqueo(recordatorio);
    if (bloqueo) return sinEnvio(bloqueo);
    const entregado = this.entregadosSinGuardar.get(claveAviso(recordatorio));
    if (entregado) return this.registrarEntrega(recordatorio, entregado);
    // A1: segunda barrera contra duplicados. Solo un proceso puede registrar este aviso en envios.
    // NC-11: un registro tan viejo como la reserva es de un proceso que se cayó, y se retoma.
    const abandonadoDesde = new Date(ciclo.getTime() - RESERVA_MS);
    const registrado = await this.recordatorios.registrarEnvio(recordatorio, ciclo, abandonadoDesde);
    if (!registrado) return sinEnvio("otro ciclo ya está enviando este aviso");

    const { entrega, fallos } = await this.recorrerCanales(recordatorio, usuario);
    // Ningún canal funcionó: queda pendiente para el próximo ciclo y cuenta un intento (A5).
    if (!entrega) return this.registrarFallo(recordatorio, fallos, ciclo);
    return this.registrarEntrega(recordatorio, entrega);
  }

  /**
   * A5: cuenta el intento fallido para que el aviso no se reintente para siempre.
   * A1: libera el registro de envios y acorta la reserva para que el próximo ciclo lo vuelva a tomar (A6).
   */
  private async registrarFallo(recordatorio: Recordatorio, fallos: string[], ciclo: Date): Promise<ResultadoEnvio> {
    recordatorio.intentos = (recordatorio.intentos ?? 0) + 1;
    recordatorio.reservadoHasta = new Date(ciclo.getTime() + ESPERA_REINTENTO_MS);
    await this.recordatorios.anularEnvio(recordatorio);
    await this.recordatorios.guardar(recordatorio);
    return sinEnvio(fallos.join(" | ") || "ningún canal disponible");
  }

  /** Recorre los canales en orden de prioridad y se detiene en el primero que entrega. */
  private async recorrerCanales(recordatorio: Recordatorio, usuario: Usuario): Promise<Recorrido> {
    const fallos: string[] = [];
    for (const canal of this.canales) {
      if (!canal.estaDisponible(usuario)) continue;
      const intento = await this.intentarCanal(canal, recordatorio, usuario);
      if (typeof intento !== "string") return { entrega: { canal, resultado: intento }, fallos };
      fallos.push(intento);
    }
    return { fallos };
  }

  /**
   * Entrega por un canal: devuelve su resultado si tuvo éxito o el motivo del fallo (NC-10).
   * A2: con el circuito abierto el canal se salta sin llamarlo; la llamada tiene un timeout.
   * Solo un error o un timeout cuentan como fallo del servicio; un rechazo del destinatario no.
   */
  private async intentarCanal(
    canal: CanalNotificacion, recordatorio: Recordatorio, usuario: Usuario,
  ): Promise<ResultadoEnvio | string> {
    const circuito = this.circuitos.get(canal)!;
    if (!circuito.permite()) return `${canal.nombre}: circuito abierto, se omite`;
    try {
      const resultado = await conTimeout(canal.enviar(recordatorio, usuario), this.timeoutMs);
      circuito.exito();
      return resultado.exito ? resultado : `${canal.nombre}: ${resultado.detalle ?? "rechazado"}`;
    } catch (error) {
      circuito.fallo();
      return `${canal.nombre}: ${mensajeError(error)}`;
    }
  }

  /**
   * NC-06: el aviso YA llegó. Un error al guardar no debe hacer que se pruebe otro canal.
   * Se recuerda la entrega para guardarla, sin repetir el envío, cuando un ciclo lo vuelva a tomar.
   */
  private async registrarEntrega(recordatorio: Recordatorio, entrega: Entrega): Promise<ResultadoEnvio> {
    const { canal, resultado } = entrega;
    recordatorio.enviado = true;
    recordatorio.canalUsado = canal.nombre;
    try {
      await this.recordatorios.guardar(recordatorio);
      this.entregadosSinGuardar.delete(claveAviso(recordatorio));
    } catch (error) {
      this.entregadosSinGuardar.set(claveAviso(recordatorio), entrega);
      return { ...resultado, detalle: `entregado, pero no se pudo guardar el estado: ${mensajeError(error)}` };
    }
    return resultado;
  }

  /**
   * Lo ejecuta una tarea programada (cron) cada minuto.
   * A1: el ciclo reserva su lote; si el proceso muere, la reserva vence a los 5 minutos.
   * A6: después de un lote lleno toma otro, hasta vaciar la cola o agotar el presupuesto de tiempo.
   * `ahora` no cambia durante el ciclo, así que un aviso fallido no puede volver a entrar en él.
   */
  async procesarPendientes(ahora: Date): Promise<ResultadoEnvio[]> {
    const limite = this.reloj() + PRESUPUESTO_MS;
    const reservaHasta = new Date(ahora.getTime() + RESERVA_MS);
    const resultados: ResultadoEnvio[] = [];
    let lote: Recordatorio[];
    do {
      lote = await this.recordatorios.reservarPendientes(ahora, LOTE_MAX, reservaHasta);
      resultados.push(...(await this.procesarLote(lote, ahora)));
    } while (lote.length === LOTE_MAX && this.reloj() < limite);
    return resultados;
  }

  /** A2: hasta CONCURRENCIA avisos en vuelo a la vez; los resultados conservan el orden del lote. */
  private async procesarLote(lote: Recordatorio[], ciclo: Date): Promise<ResultadoEnvio[]> {
    const resultados: ResultadoEnvio[] = new Array(lote.length);
    let siguiente = 0;
    const trabajador = async () => {
      while (siguiente < lote.length) {
        const i = siguiente++;
        resultados[i] = await this.procesarUno(lote[i], ciclo);
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrencia, lote.length) }, trabajador));
    return resultados;
  }

  /** A7: el usuario se eliminó. Se cancela el aviso para que ningún ciclo lo vuelva a tomar. */
  private async cancelarHuerfano(r: Recordatorio): Promise<ResultadoEnvio> {
    r.cancelado = true;
    await this.recordatorios.guardar(r);
    return sinEnvio(`usuario ${r.idUsuario} no encontrado`);
  }

  /** NC-07: un recordatorio con problemas no detiene el resto del lote. */
  private async procesarUno(r: Recordatorio, ciclo: Date): Promise<ResultadoEnvio> {
    try {
      const usuario = await this.usuarios.buscar(r.idUsuario);
      if (!usuario) return await this.cancelarHuerfano(r);
      return await this.enviarAviso(r, usuario, ciclo);
    } catch (error) {
      return sinEnvio(`recordatorio ${r.idRecordatorio}: ${mensajeError(error)}`);
    }
  }
}
