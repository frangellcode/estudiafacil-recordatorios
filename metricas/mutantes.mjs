// Análisis de mutantes (mutation testing) hecho a mano: introduce un defecto pequeño
// en una copia del código, ejecuta la batería completa y verifica si alguna prueba falla
// ("mutante muerto") o si todas siguen pasando ("mutante vivo").
// Complementa la cobertura: mide si las pruebas DETECTAN errores, no solo si ejecutan líneas.
//
// Uso: node metricas/mutantes.mjs
// Unidad V: los fragmentos M07, M09 y M10 se ajustaron al código refactorizado (mismo defecto).

import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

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
  ["M25", P, "    if (!(await this.recordatorios.registrarEnvio(recordatorio))) return sinEnvio(\"otro ciclo ya está enviando este aviso\");\n", "", "sin registro en envios: el aviso se puede enviar dos veces"],
  ["M26", P, "    await this.recordatorios.anularEnvio(recordatorio);\n", "", "un fallo deja el registro en envios y el aviso no se reintenta"],
  ["M27", P, "    recordatorio.reservadoHasta = reintentarDesde;\n", "", "un fallo no libera la reserva y el reintento espera 5 min"],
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
  ["M40", P, "new Date(ahora.getTime() + ESPERA_REINTENTO_MS)", "new Date(ahora.getTime())", "un aviso fallido gasta sus 5 intentos en un solo ciclo"],
  ["M41", P, "export const ESPERA_REINTENTO_MS = 30_000;", "export const ESPERA_REINTENTO_MS = 90_000;", "el reintento se salta el próximo ciclo"],
  ["M42", P, "export const PRESUPUESTO_MS = 45_000;", "export const PRESUPUESTO_MS = 90_000;", "el presupuesto supera el periodo del cron"],
  ["M43", P, "this.reloj() < limite", "this.reloj() <= limite", "se empieza un lote con el presupuesto agotado"],
];

const base = process.cwd();
let muertos = 0;
const vivos = [];
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
console.log(`=== Análisis de mutantes · v${version} · ${new Date().toISOString()} ===\n`);
for (const [id, archivo, original, mutado, descripcion] of mutantes) {
  const dir = mkdtempSync(join(tmpdir(), "mut-"));
  cpSync(base, dir, { recursive: true, filter: (s) => !s.includes("node_modules") });
  const ruta = join(dir, archivo);
  const codigo = readFileSync(ruta, "utf8");
  if (!codigo.includes(original)) throw new Error(`${id}: no se encontró el fragmento a mutar`);
  writeFileSync(ruta, codigo.replace(original, mutado));
  const r = spawnSync(process.execPath, ["--test", "test/**/*.test.ts"], { cwd: dir, encoding: "utf8" });
  const fallos = /ℹ fail (\d+)/.exec(r.stdout)?.[1] ?? "?";
  const muerto = r.status !== 0;
  if (muerto) muertos++; else vivos.push(id);
  console.log(`${id}  ${muerto ? "MUERTO" : "VIVO  "}  pruebas que fallan: ${String(fallos).padStart(2)}  ·  ${descripcion}`);
  rmSync(dir, { recursive: true, force: true });
}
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

