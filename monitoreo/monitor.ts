// Semana VIII · Monitoreo del ciclo del cron (procesarPendientes) durante un pico de avisos.
// Ejecuta el componente con el cron real (un ciclo cada 60 s, reloj real) contra PostgreSQL y registra:
//   retraso de cada aviso (hora de entrega − fecha_aviso), cola pendiente, duración de cada ciclo, errores,
//   CPU, memoria, bloqueo del event loop (node:perf_hooks) y consultas a la BD (pg_stat_statements).
// Firebase es un doble que responde en 50 ms, la misma latencia de las mediciones anteriores.
//
// Uso: BD_URL=postgres://... node monitoreo/monitor.ts <carpeta src> <etiqueta> <carpeta salida> [avisos]
// <carpeta src> permite medir dos versiones del componente con el mismo monitor.
// CUIDADO: borra y vuelve a crear el esquema public de esa base de datos.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { RecordatoriosPostgres, UsuariosPostgres } from "./repositoriosPostgres.ts";

const [src, etiqueta, salida, avisos = "3000"] = process.argv.slice(2);
if (!src || !etiqueta || !salida || !process.env.BD_URL) throw new Error("Faltan argumentos o BD_URL");
const N = Number(avisos);
const HISTORICO = 100_000;  // avisos ya enviados, para que la tabla no esté vacía
const PERIODO_MS = 60_000;  // cron: cada minuto
const FCM_MS = 50;
const CICLOS_MAX = 15;

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) => xs[Math.max(0, Math.ceil((p / 100) * xs.length) - 1)];
const lineas: string[] = [];
const log = (t = "") => { console.log(t); lineas.push(t); };

const bd = new pg.Pool({ connectionString: process.env.BD_URL, max: 12 });
const raiz = resolve(import.meta.dirname, "..");
await bd.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP EXTENSION IF EXISTS pg_stat_statements;");
await bd.query(readFileSync(join(raiz, "monitoreo/esquema_base.sql"), "utf8"));
await bd.query(readFileSync(join(raiz, "bd/migraciones/001_a1_reserva_y_envios.sql"), "utf8"));
await bd.query(`INSERT INTO usuarios (nombre, correo, token_dispositivo)
  SELECT 'Est' || i, 'e' || i || '@ejemplo.test', 'tok-' || i FROM generate_series(1, ${N}) i`);
await bd.query(`INSERT INTO recordatorios (id_tarea, id_usuario, titulo_tarea, horas_antes, fecha_aviso, mensaje, enviado, canal_usado)
  SELECT i, 1 + i % ${N}, 'Tarea ' || i, 24, now() - interval '1 day' - i * interval '1 minute', 'histórico', true, 'push-fcm'
  FROM generate_series(1, ${HISTORICO}) i`);

// El pico: N avisos con la misma fecha, la del primer ciclo del cron.
const t0 = Date.now() + 1_500;
await bd.query(`INSERT INTO recordatorios (id_tarea, id_usuario, titulo_tarea, horas_antes, fecha_aviso, mensaje)
  SELECT ${HISTORICO} + i, i, 'Tarea ' || i, 24, $1, 'Tarea ' || i || ' vence en 24 horas' FROM generate_series(1, ${N}) i`, [new Date(t0)]);
await bd.query("ANALYZE");
await bd.query("SELECT pg_stat_statements_reset()");

const entregas: { token: string; ms: number }[] = [];
const { crearProgramadorRecordatorios } = await import(pathToFileURL(join(resolve(src), "configuracion.ts")).href);
const programador = crearProgramadorRecordatorios({
  fcm: { async send(m: { token: string }) { await esperar(FCM_MS); entregas.push({ token: m.token, ms: Date.now() - t0 }); return "msg"; } },
  bandeja: { async agregar() {} },
  correo: { async enviar() {} },
  recordatorios: new RecordatoriosPostgres(bd),
  usuarios: new UsuariosPostgres(bd),
});

log(`=== Monitoreo del ciclo del cron · ${etiqueta} · Node ${process.version} · inicio ${new Date(t0).toISOString()} ===`);
log(`Pico de ${N} avisos con la misma fecha · ${HISTORICO} avisos históricos · cron cada ${PERIODO_MS / 1000} s · FCM simulado ${FCM_MS} ms\n`);

await esperar(t0 - Date.now());
const bucle = monitorEventLoopDelay({ resolution: 10 });
bucle.enable();
const cpu0 = process.cpuUsage();
const muestras: { s: number; pendientes: number; rssMB: number }[] = [];
const muestrear = () => muestras.push({ s: Math.round((Date.now() - t0) / 1000), pendientes: N - entregas.length, rssMB: Math.round(process.memoryUsage.rss() / 1048576) });
muestrear();
const reloj = setInterval(muestrear, 1_000);

const ciclos: { ciclo: number; inicio_s: number; duracion_ms: number; procesados: number; entregados: number; errores: number; pendientes: number }[] = [];
for (let c = 0; c < CICLOS_MAX && entregas.length < N; c++) {
  await esperar(Math.max(0, t0 + c * PERIODO_MS - Date.now()));
  const inicio = Date.now();
  const res: { exito: boolean }[] = await programador.procesarPendientes(new Date(inicio));
  const entregados = res.filter((r) => r.exito).length;
  const fila = { ciclo: c + 1, inicio_s: (inicio - t0) / 1000, duracion_ms: Date.now() - inicio, procesados: res.length, entregados, errores: res.length - entregados, pendientes: N - entregas.length };
  ciclos.push(fila);
  log(`ciclo ${String(fila.ciclo).padStart(2)}  t=${fila.inicio_s.toFixed(1).padStart(6)} s  duración=${String(fila.duracion_ms).padStart(6)} ms  ` +
    `procesados=${String(fila.procesados).padStart(5)}  errores=${fila.errores}  quedan pendientes=${String(fila.pendientes).padStart(5)}`);
}
clearInterval(reloj);
muestrear();
const cpu = process.cpuUsage(cpu0);
bucle.disable();

const retrasos = entregas.map((e) => e.ms).sort((a, b) => a - b);
const ocupado = ciclos.reduce((s, c) => s + c.duracion_ms, 0);
const consultas = (await bd.query(`SELECT calls::int, round(mean_exec_time::numeric, 3)::float AS media_ms, round(total_exec_time::numeric, 1)::float AS total_ms,
    left(regexp_replace(query, '\\s+', ' ', 'g'), 62) AS consulta
  FROM pg_stat_statements s JOIN pg_database d ON d.oid = s.dbid AND d.datname = current_database()
  WHERE query ~ '(recordatorios|envios|usuarios)' ORDER BY total_exec_time DESC`)).rows;
const estado = (await bd.query(`SELECT count(*) FILTER (WHERE enviado)::int AS enviados, count(*) FILTER (WHERE NOT enviado)::int AS sin_enviar
  FROM recordatorios WHERE id_tarea > ${HISTORICO}`)).rows[0];
const resumen = {
  etiqueta, inicio: new Date(t0).toISOString(), avisos: N, ciclos: ciclos.length,
  retraso_s: { p50: pct(retrasos, 50) / 1000, p95: pct(retrasos, 95) / 1000, max: retrasos.at(-1)! / 1000 },
  en_el_primer_minuto: retrasos.filter((x) => x < 60_000).length,
  errores: ciclos.reduce((s, c) => s + c.errores, 0),
  duplicados: entregas.length - new Set(entregas.map((e) => e.token)).size,
  ocupado_ms: ocupado, avisos_por_s_activo: Math.round((entregas.length / ocupado) * 1000),
  cpu_ms: Math.round((cpu.user + cpu.system) / 1000), rss_max_mb: Math.max(...muestras.map((m) => m.rssMB)),
  event_loop_p99_ms: Math.round(bucle.percentile(99) / 1e4) / 100,
  consultas_bd: consultas.reduce((s: number, q: { calls: number }) => s + q.calls, 0),
  ms_bd: Math.round(consultas.reduce((s: number, q: { total_ms: number }) => s + q.total_ms, 0)),
  estado_final_bd: estado,
};

log(`\nRetraso de entrega      p50=${resumen.retraso_s.p50.toFixed(1)} s  p95=${resumen.retraso_s.p95.toFixed(1)} s  máx=${resumen.retraso_s.max.toFixed(1)} s`);
log(`En el primer minuto     ${resumen.en_el_primer_minuto} de ${N} (${((100 * resumen.en_el_primer_minuto) / N).toFixed(1)} %)`);
log(`Errores / duplicados    ${resumen.errores} / ${resumen.duplicados}   ·   en la BD: ${estado.enviados} enviados, ${estado.sin_enviar} sin enviar`);
log(`Tiempo de trabajo       ${(ocupado / 1000).toFixed(1)} s en ${ciclos.length} ciclo(s)  ·  ${resumen.avisos_por_s_activo} avisos/s mientras trabaja`);
log(`Recursos                CPU ${resumen.cpu_ms} ms  ·  memoria máx ${resumen.rss_max_mb} MB  ·  event loop p99 ${resumen.event_loop_p99_ms} ms`);
log(`\nConsultas a PostgreSQL (pg_stat_statements): ${resumen.consultas_bd} llamadas, ${resumen.ms_bd} ms en total`);
for (const q of consultas) log(`  ${String(q.calls).padStart(5)} × ${q.media_ms.toFixed(3).padStart(8)} ms = ${q.total_ms.toFixed(1).padStart(7)} ms  ${q.consulta}`);

mkdirSync(salida, { recursive: true });
writeFileSync(join(salida, `${etiqueta}.txt`), lineas.join("\n") + "\n");
writeFileSync(join(salida, `${etiqueta}.json`), JSON.stringify({ resumen, ciclos, consultas, muestras }, null, 1) + "\n");
await bd.end();
