// Semana VII (A2): un servicio que no responde no puede bloquear el ciclo del cron.
// Si la promesa no termina en `ms`, se rechaza con un error de timeout (la operación original
// se abandona; su resultado tardío se ignora).

export async function conTimeout<T>(promesa: Promise<T>, ms: number): Promise<T> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error(`sin respuesta en ${ms} ms (timeout)`)), ms);
  });
  try {
    return await Promise.race([promesa, limite]);
  } finally {
    clearTimeout(temporizador);
  }
}
