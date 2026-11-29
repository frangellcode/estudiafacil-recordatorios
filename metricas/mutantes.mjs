// Análisis de mutantes (mutation testing) hecho a mano: introduce un defecto pequeño
// en una copia del código, ejecuta la batería completa y verifica si alguna prueba falla
// ("mutante muerto") o si todas siguen pasando ("mutante vivo").
// Complementa la cobertura: mide si las pruebas DETECTAN errores, no solo si ejecutan líneas.
//
// Uso: node metricas/mutantes.mjs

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
  ["M07", P, 'if (recordatorio.cancelado) return { exito: false, canal: "ninguno", detalle: "recordatorio cancelado" };', "", "se envía un aviso cancelado"],
  ["M08", P, "if (!canal.estaDisponible(usuario)) continue;", "", "no se respeta la disponibilidad del canal"],
  ["M09", P, "return { ...resultado, detalle: `entregado, pero no se pudo guardar el estado: ${mensajeError(error)}` };", "continue;", "fallo de BD vuelve a duplicar avisos (NC-06)"],
  ["M10", P, 'fallos.push(`${canal.nombre}: ${resultado.detalle ?? "rechazado"}`); // NC-10', "", "se pierde el motivo de un rechazo"],
  ["M11", P, '${resultado.detalle ?? "rechazado"}', '${resultado.detalle ?? ""}', "rechazo sin detalle queda sin motivo"],
  ["M12", P, "    r.enviado = false;\n    r.canalUsado = undefined;", "    r.canalUsado = undefined;", "reprogramar no reactiva un aviso enviado"],
  ["M13", P, "horasAntes ?? r.horasAntes", "horasAntes ?? 24", "reprogramar ignora la anticipación guardada"],
  ["M14", P, "if (r.cancelado) throw", "if (false) throw", "se puede reprogramar un aviso cancelado"],
  ["M15", P, "if (canales.length === 0) throw", "if (canales.length < 0) throw", "programador sin canales"],
  ["M16", P, "resultados.push({ exito: false, canal: \"ninguno\", detalle: `recordatorio ${r.idRecordatorio}: ${mensajeError(error)}` });", "", "un error en el lote no deja rastro"],
  ["M17", "src/canales/CanalCorreo.ts", "/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/", "/^[^\\s@]+@[^\\s@]+$/", "correo sin dominio .ext se acepta"],
  ["M18", "src/canales/CanalPushFCM.ts", "usuario.tokenDispositivo?.trim()", "usuario.tokenDispositivo", "token de solo espacios se acepta"],
];

const base = process.cwd();
let muertos = 0;
const vivos = [];
console.log(`=== Análisis de mutantes · v0.2.1 · ${new Date().toISOString()} ===\n`);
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
