// Reloj de la aplicación. En la demostración se puede adelantar para no esperar horas por un aviso;
// el componente y el cron usan esta misma hora.

import type { BaseDatos } from "./datos/baseDatos.ts";

export class Reloj {
  private minutos = 0;
  private readonly bd: BaseDatos;
  constructor(bd: BaseDatos) { this.bd = bd; }

  async cargar(): Promise<void> {
    this.minutos = (await this.bd.query("SELECT minutos FROM reloj_demo")).rows[0].minutos;
  }
  ahora(): number { return Date.now() + this.minutos * 60_000; }

  async adelantar(minutos: number): Promise<void> {
    if (!Number.isInteger(minutos) || minutos < 1 || minutos > 10_080) throw new Error("Los minutos deben ser un entero entre 1 y 10080");
    await this.bd.query("UPDATE reloj_demo SET minutos = minutos + $1", [minutos]);
    await this.cargar();
  }
}
