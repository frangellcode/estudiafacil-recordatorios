// Ejecuta el ciclo del componente cada minuto y guarda los indicadores de los últimos ciclos.

import type { ProgramadorRecordatorios } from "../src/ProgramadorRecordatorios.ts";
import type { Reloj } from "./Reloj.ts";

export interface Ciclo { hora: string; duracionMs: number; procesados: number; entregados: number; sinEntregar: number }
const HISTORIAL = 8;

export class Cron {
  readonly ciclos: Ciclo[] = []; // el más reciente primero
  private enCurso?: Promise<Ciclo>;
  private temporizador?: ReturnType<typeof setInterval>;
  private readonly programador: ProgramadorRecordatorios;
  private readonly reloj: Reloj;
  constructor(programador: ProgramadorRecordatorios, reloj: Reloj) { this.programador = programador; this.reloj = reloj; }

  iniciar(periodoMs: number, alFallar: (error: unknown) => void): void {
    this.temporizador = setInterval(() => { this.ejecutar().catch(alFallar); }, periodoMs);
  }
  /** Detiene el cron y espera a que termine el ciclo en curso. */
  async detener(): Promise<void> {
    clearInterval(this.temporizador);
    await this.enCurso?.catch(() => {});
  }
  get ocupado(): boolean { return this.enCurso !== undefined; }

  /** Si ya hay un ciclo en curso, devuelve ese mismo. */
  ejecutar(): Promise<Ciclo> {
    this.enCurso ??= this.ciclo().finally(() => { this.enCurso = undefined; });
    return this.enCurso;
  }

  private async ciclo(): Promise<Ciclo> {
    const hora = new Date(this.reloj.ahora());
    const inicio = performance.now();
    const resultados = await this.programador.procesarPendientes(hora);
    const entregados = resultados.filter((r) => r.exito).length;
    const ciclo = { hora: hora.toISOString(), duracionMs: Math.round(performance.now() - inicio), procesados: resultados.length, entregados, sinEntregar: resultados.length - entregados };
    this.ciclos.unshift(ciclo);
    this.ciclos.length = Math.min(this.ciclos.length, HISTORIAL);
    return ciclo;
  }
}
