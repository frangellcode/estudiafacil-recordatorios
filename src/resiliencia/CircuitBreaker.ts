// Semana VII (A2): circuit breaker por canal (Nygard, 2018).
// Cerrado: deja pasar los envíos. Tras FALLOS_PARA_ABRIR fallos seguidos del servicio se abre y,
// durante PAUSA_MS, el canal se salta sin llamarlo (el aviso va directo al plan B).
// Al terminar la pausa deja pasar el siguiente intento (semiabierto): si responde se cierra,
// si vuelve a fallar se abre otra pausa completa.

export const FALLOS_PARA_ABRIR = 5;
export const PAUSA_MS = 60_000;

export class CircuitBreaker {
  private fallosSeguidos = 0;
  private abiertoHasta = 0;
  private readonly reloj: () => number;

  constructor(reloj: () => number = Date.now) {
    this.reloj = reloj;
  }

  /** true si se puede llamar al servicio (cerrado o semiabierto). */
  permite(): boolean {
    return this.reloj() >= this.abiertoHasta;
  }

  /** El servicio respondió (aunque haya rechazado al destinatario): se cierra el circuito. */
  exito(): void {
    this.fallosSeguidos = 0; // abiertoHasta ya quedó en el pasado: solo se llega aquí si permite()
  }

  /** El servicio falló o no respondió a tiempo. */
  fallo(): void {
    this.fallosSeguidos++;
    if (this.fallosSeguidos >= FALLOS_PARA_ABRIR) this.abiertoHasta = this.reloj() + PAUSA_MS;
  }
}
