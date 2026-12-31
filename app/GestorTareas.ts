// Casos de uso del estudiante: registrar, editar, completar y eliminar tareas (UC1, UC3, UC4 y UC8).
// Cada operación mantiene al día su aviso por medio del Programador de Recordatorios.

import type { ProgramadorRecordatorios } from "../src/ProgramadorRecordatorios.ts";
import type { BaseDatos } from "./datos/baseDatos.ts";
import type { Reloj } from "./Reloj.ts";

export interface DatosTarea { idUsuario: number; titulo: string; materia: string; fechaLimite: string; horasAntes: number }

const TEXTO_MAX = 120;

export class GestorTareas {
  private readonly bd: BaseDatos;
  private readonly programador: ProgramadorRecordatorios;
  private readonly reloj: Reloj;
  constructor(bd: BaseDatos, programador: ProgramadorRecordatorios, reloj: Reloj) {
    this.bd = bd; this.programador = programador; this.reloj = reloj;
  }

  async crear(d: DatosTarea): Promise<number> {
    const titulo = this.texto(d.titulo, "El título");
    const materia = this.texto(d.materia, "La materia");
    const fecha = this.fechaFutura(d.fechaLimite);
    await this.exigirUsuario(d.idUsuario);
    const id = (await this.bd.query("SELECT nextval('tareas_id_tarea_seq')::int AS id")).rows[0].id as number;
    const aviso = await this.programador.programarAviso(id, d.idUsuario, titulo, fecha, d.horasAntes);
    await this.bd.query(
      "INSERT INTO tareas (id_tarea, id_usuario, id_recordatorio, titulo, materia, fecha_limite) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, d.idUsuario, aviso.idRecordatorio, titulo, materia, fecha]);
    return id;
  }

  async editar(idTarea: number, fechaLimite: string, horasAntes: number): Promise<void> {
    const tarea = await this.exigirTarea(idTarea);
    if (tarea.completada) throw new Error("Una tarea completada no se puede editar");
    const fecha = this.fechaFutura(fechaLimite);
    await this.programador.reprogramarAviso(tarea.id_recordatorio, fecha, horasAntes);
    await this.bd.query("UPDATE tareas SET fecha_limite = $2 WHERE id_tarea = $1", [idTarea, fecha]);
  }

  async completar(idTarea: number): Promise<void> {
    const tarea = await this.exigirTarea(idTarea);
    await this.programador.cancelarAviso(tarea.id_recordatorio);
    await this.bd.query("UPDATE tareas SET completada = true WHERE id_tarea = $1", [idTarea]);
  }

  async eliminar(idTarea: number): Promise<void> {
    const tarea = await this.exigirTarea(idTarea);
    await this.programador.cancelarAviso(tarea.id_recordatorio);
    await this.bd.query("DELETE FROM tareas WHERE id_tarea = $1", [idTarea]);
  }

  /** A7: los avisos que le queden los cancela el próximo ciclo del cron. */
  async eliminarUsuario(idUsuario: number): Promise<void> {
    await this.exigirUsuario(idUsuario);
    await this.bd.query("DELETE FROM tareas WHERE id_usuario = $1", [idUsuario]);
    await this.bd.query("UPDATE usuarios SET eliminado_en = $2 WHERE id_usuario = $1", [idUsuario, new Date(this.reloj.ahora())]);
  }

  private texto(valor: unknown, campo: string): string {
    const limpio = typeof valor === "string" ? valor.trim() : "";
    if (limpio === "" || limpio.length > TEXTO_MAX) throw new Error(`${campo} debe tener entre 1 y ${TEXTO_MAX} caracteres`);
    return limpio;
  }
  private fechaFutura(valor: string): Date {
    const fecha = new Date(valor);
    if (!(fecha.getTime() > this.reloj.ahora())) throw new Error("La fecha límite debe ser una fecha futura");
    return fecha;
  }
  private async exigirUsuario(id: number): Promise<void> {
    const { rows } = await this.bd.query("SELECT 1 FROM usuarios WHERE id_usuario = $1 AND eliminado_en IS NULL", [id]);
    if (rows.length === 0) throw new Error("El estudiante no existe");
  }
  private async exigirTarea(id: number): Promise<{ id_recordatorio: number; completada: boolean }> {
    const { rows } = await this.bd.query("SELECT id_recordatorio, completada FROM tareas WHERE id_tarea = $1", [id]);
    if (rows.length === 0) throw new Error("La tarea no existe");
    return rows[0];
  }
}
