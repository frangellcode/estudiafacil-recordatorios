// Análisis de mutantes (mutation testing) hecho a mano: introduce un defecto pequeño
// en una copia del código, ejecuta la batería completa y verifica si alguna prueba falla
// ("mutante muerto") o si todas siguen pasando ("mutante vivo").
// Complementa la cobertura: mide si las pruebas DETECTAN errores, no solo si ejecutan líneas.
//
// Uso: node metricas/mutantes.mjs
// Unidad V: los fragmentos M07, M09 y M10 se ajustaron al código refactorizado (mismo defecto).

import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";

const P = "src/ProgramadorRecordatorios.ts";
const mutantes = [
  ["M01", P, "horasAntes < 1 ||", "horasAntes < 0 ||", "validarDatos acepta 0 horas"],
  ["M02", P, "horasAntes > HORAS_ANTES_MAX", "horasAntes >= HORAS_ANTES_MAX", "validarDatos rechaza el límite de 168 h"],
  ["M03", P, 'horas === 1 ? "hora"', 'horas === 0 ? "hora"', 'mensaje vuelve a decir "1 horas"'],
  ["M04", P, "fechaLimite.getTime() - horasAntes * MS_POR_HORA", "fechaLimite.getTime() + horasAntes * MS_POR_HORA", "aviso calculado después del vencimiento"],
  ["M05", P, "if (!r || r.enviado) return false;", "if (!r) return false;", "se puede cancelar un aviso ya enviado"],
  ["M06", P, "    if (r.cancelado) return true;\n", "", "cancelar dos veces reescribe el registro"],
  ["M07", P, 'if (r.cancelado) return "recordatorio cancelado";', "", "se envía un aviso cancelado"],
  ["M08", P, "if (!canal.estaDisponible(usuario)) continue;", "", "no se respeta la disponibilidad del canal"],
  ["M09", P, "return { ...resultado, detalle: `entregado, pero no se pudo guardar el estado: ${mensajeError(error)}` };", "recordatorio.enviado = false; return sinEnvio(mensajeError(error));", "fallo de BD vuelve a duplicar avisos (NC-06)"],
  ["M10", P, "      fallos.push(intento);\n", "", "se pierde el motivo de un rechazo"],
  ["M11", P, '${resultado.detalle ?? "rechazado"}', '${resultado.detalle ?? ""}', "rechazo sin detalle queda sin motivo"],
  ["M12", P, "    r.enviado = false;\n    r.canalUsado = undefined;", "    r.canalUsado = undefined;", "reprogramar no reactiva un aviso enviado"],
  ["M13", P, "horasAntes ?? r.horasAntes", "horasAntes ?? 24", "reprogramar ignora la anticipación guardada"],
  ["M14", P, "if (r.cancelado) throw", "if (false) throw", "se puede reprogramar un aviso cancelado"],
  ["M15", P, "if (canales.length === 0) throw", "if (canales.length < 0) throw", "programador sin canales"],
  ["M16", P, "return sinEnvio(`recordatorio ${r.idRecordatorio}: ${mensajeError(error)}`);", "return sinEnvio(\"\");", "un error en el lote no deja rastro"],
  ["M17", "src/canales/CanalCorreo.ts", "/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/", "/^[^\\s@]+@[^\\s@]+$/", "correo sin dominio .ext se acepta"],
  ["M18", "src/canales/CanalPushFCM.ts", "usuario.tokenDispositivo?.trim()", "usuario.tokenDispositivo", "token de solo espacios se acepta"],
  // Semana VI (A5): defectos típicos del límite de intentos.
  ["M19", P, "(r.intentos ?? 0) >= MAX_INTENTOS", "(r.intentos ?? 0) > MAX_INTENTOS", "se permite un sexto intento"],
  ["M20", P, "(recordatorio.intentos ?? 0) + 1", "(recordatorio.intentos ?? 0) + 0", "el intento fallido no se cuenta"],
  ["M21", P, "    r.intentos = 0; // A5", "    // A5", "reprogramar no devuelve los intentos"],
  ["M22", P, "    await this.recordatorios.guardar(recordatorio);\n    return sinEnvio(", "    return sinEnvio(", "el intento no se guarda en la BD"],
  // Semana VII (A1): defectos típicos de la reserva del lote y del registro de envíos.
  ["M23", P, "new Date(ahora.getTime() + RESERVA_MS)", "new Date(ahora.getTime())", "la reserva vence al instante: dos ciclos toman el mismo lote"],
  ["M24", P, "export const RESERVA_MS = 5 * 60 * 1000;", "export const RESERVA_MS = 30 * 1000;", "reserva de 30 s: un ciclo lento pierde su lote"],
  ["M25", P, "    if (!registrado) return sinEnvio(\"otro ciclo ya está enviando este aviso\");\n", "", "sin registro en envios: el aviso se puede enviar dos veces"],
  ["M26", P, "    await this.recordatorios.anularEnvio(recordatorio);\n", "", "un fallo deja el registro en envios y el aviso no se reintenta"],
  ["M27", P, "    recordatorio.reservadoHasta = new Date(ciclo.getTime() + ESPERA_REINTENTO_MS);\n", "", "un fallo no libera la reserva y el reintento espera 5 min"],
  ["M37", P, "    r.reservadoHasta = undefined; // A1 (revisión PR #3)", "    // A1 (revisión PR #3)", "reprogramar hereda la reserva y el aviso sale hasta 5 min tarde"],
  // Semana VII (A2): defectos típicos de la concurrencia, el timeout y el circuit breaker.
  ["M28", P, "Math.min(this.concurrencia, lote.length)", "Math.min(1, lote.length)", "el ciclo vuelve a ser secuencial"],
  ["M29", P, "export const CONCURRENCIA = 10;", "export const CONCURRENCIA = 50;", "sin límite real de avisos en vuelo"],
  ["M30", P, "await conTimeout(canal.enviar(recordatorio, usuario), this.timeoutMs)", "await canal.enviar(recordatorio, usuario)", "un canal colgado bloquea el aviso"],
  ["M31", P, "    if (!circuito.permite()) return", "    if (false) return", "con el circuito abierto se sigue llamando a Firebase"],
  ["M32", P, "      circuito.exito();\n", "", "un éxito no reinicia la cuenta de fallos"],
  ["M33", P, "      circuito.fallo();\n", "", "los fallos no se cuentan: el circuito nunca se abre"],
  ["M34", "src/resiliencia/CircuitBreaker.ts", "this.fallosSeguidos >= FALLOS_PARA_ABRIR", "this.fallosSeguidos > FALLOS_PARA_ABRIR", "el circuito se abre en el 6.º fallo"],
  ["M35", "src/resiliencia/CircuitBreaker.ts", "this.reloj() >= this.abiertoHasta", "this.reloj() > this.abiertoHasta", "la pausa dura un instante de más"],
  // Semana VIII (A6): defectos típicos del vaciado de la cola por lotes.
  ["M38", P, "while (lote.length === LOTE_MAX && this.reloj() < limite)", "while (false)", "el ciclo vuelve a procesar un solo lote (v0.3.0)"],
  ["M39", P, "lote.length === LOTE_MAX && this.reloj() < limite", "lote.length === LOTE_MAX", "sin presupuesto: el ciclo puede durar más de un minuto"],
  ["M40", P, "new Date(ciclo.getTime() + ESPERA_REINTENTO_MS)", "new Date(ciclo.getTime())", "un aviso fallido gasta sus 5 intentos en un solo ciclo"],
  ["M41", P, "export const ESPERA_REINTENTO_MS = 30_000;", "export const ESPERA_REINTENTO_MS = 90_000;", "el reintento se salta el próximo ciclo"],
  ["M42", P, "export const PRESUPUESTO_MS = 45_000;", "export const PRESUPUESTO_MS = 90_000;", "el presupuesto supera el periodo del cron"],
  ["M43", P, "this.reloj() < limite", "this.reloj() <= limite", "se empieza un lote con el presupuesto agotado"],
  // Trabajo final (NC-11 y A7): defectos típicos del envío interrumpido y del usuario eliminado.
  ["M44", P, "new Date(ciclo.getTime() - RESERVA_MS)", "new Date(0)", "un envío interrumpido nunca se retoma (NC-11, v0.3.1)"],
  ["M45", P, "new Date(ciclo.getTime() - RESERVA_MS)", "new Date(ciclo.getTime())", "se retoma un envío que sigue en curso: aviso duplicado"],
  ["M46", P, "      this.entregadosSinGuardar.set(claveAviso(recordatorio), entrega);\n", "", "una entrega sin guardar se repite al vencer la reserva"],
  ["M47", P, "      this.entregadosSinGuardar.delete(claveAviso(recordatorio));\n", "", "la entrega guardada se queda en memoria y bloquea un envío futuro"],
  ["M48", P, "    r.cancelado = true;\n    await this.recordatorios.guardar(r);\n    return sinEnvio(`usuario", "    return sinEnvio(`usuario", "el aviso de un usuario eliminado se retoma sin límite (A7)"],
  ["M49", P, "    await this.recordatorios.guardar(r);\n    return sinEnvio(`usuario", "    return sinEnvio(`usuario", "la cancelación por usuario eliminado no se guarda"],
];

const base = process.cwd();
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
console.log(`=== Análisis de mutantes · v${version} · ${new Date().toISOString()} ===\n`);

/** Copia el proyecto, introduce el defecto, ejecuta la batería completa y devuelve si alguna prueba falló. */
function probar([id, archivo, original, mutado, descripcion]) {
  const dir = mkdtempSync(join(tmpdir(), "mut-"));
  cpSync(base, dir, { recursive: true, filter: (s) => !/^\/(node_modules|\.git|reporte|datos)(\/|$)/.test(s.slice(base.length)) });
  const ruta = join(dir, archivo);
  const codigo = readFileSync(ruta, "utf8");
  if (!codigo.includes(original)) throw new Error(`${id}: no se encontró el fragmento a mutar`);
  writeFileSync(ruta, codigo.replace(original, () => mutado));
  return new Promise((listo) => {
    execFile(process.execPath, ["--test", "test/**/*.test.ts"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 26 }, (error, salida) => {
      const fallos = /ℹ fail (\d+)/.exec(salida)?.[1] ?? "?";
      rmSync(dir, { recursive: true, force: true });
      listo({ id, muerto: Boolean(error), linea: `${id}  ${error ? "MUERTO" : "VIVO  "}  pruebas que fallan: ${fallos.padStart(2)}  ·  ${descripcion}` });
    });
  });
}

// Trabajo final: cada mutante usa su propia copia, así que se prueban varios a la vez.
const resultados = new Array(mutantes.length);
let siguiente = 0;
await Promise.all(Array.from({ length: Math.max(1, Math.min(4, availableParallelism() >> 1)) }, async () => {
  while (siguiente < mutantes.length) {
    const i = siguiente++;
    resultados[i] = await probar(mutantes[i]);
  }
}));
for (const { linea } of resultados) console.log(linea);
const vivos = resultados.filter((r) => !r.muerto).map((r) => r.id);
const muertos = mutantes.length - vivos.length;
console.log(`\nMutantes: ${mutantes.length}  ·  muertos: ${muertos}  ·  vivos: ${vivos.length} (${vivos.join(", ") || "ninguno"})`);
console.log(`Puntuación de mutación: ${((100 * muertos) / mutantes.length).toFixed(1)} %`);

// Semana VI: con MUTACION_MIN definido, el script falla (código 1) si la puntuación queda por debajo.
// La CI lo usa con MUTACION_MIN=90, la meta de A4.
const minimo = Number(process.env.MUTACION_MIN);
if (minimo) {
  const puntuacion = (100 * muertos) / mutantes.length;
  console.log(puntuacion >= minimo ? `✔ Umbral cumplido: ${puntuacion.toFixed(1)} % ≥ ${minimo} %`
    : `✖ UMBRAL NO CUMPLIDO: ${puntuacion.toFixed(1)} % < ${minimo} %`);
  if (puntuacion < minimo) process.exitCode = 1;
}

