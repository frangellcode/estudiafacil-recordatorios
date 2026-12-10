// Prueba de carga del ciclo del cron (procesarPendientes) sobre la versión v0.2.1.
// Los servicios externos son dobles con latencia simulada, para medir el comportamiento
// del componente con tiempos de respuesta parecidos a los reales.
//
// Uso: node metricas/rendimiento.ts

import { performance } from "node:perf_hooks";
import { ProgramadorRecordatorios } from "../src/ProgramadorRecordatorios.ts";
import type { RepositorioRecordatorios, RepositorioUsuarios } from "../src/ProgramadorRecordatorios.ts";
import { crearProgramadorRecordatorios } from "../src/configuracion.ts";
import type { Recordatorio, ResultadoEnvio, Usuario } from "../src/modelos.ts";

const esperar = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

interface Latencias { bd: number; fcm: number; bandeja: number; smtp: number; fcmCaido?: boolean }

class RepoConLatencia implements RepositorioRecordatorios {
  datos = new Map<number, Recordatorio>();
  private seq = 0;
  private lat: Latencias;
  constructor(lat: Latencias) { this.lat = lat; }
  async nuevoId() { return ++this.seq; }
  async guardar(r: Recordatorio) { await esperar(this.lat.bd); this.datos.set(r.idRecordatorio, r); }
  async buscar(id: number) { await esperar(this.lat.bd); return this.datos.get(id); }
  // Semana VII (A1): reserva del lote y tabla envios, cada una con una consulta a la BD.
  private envios = new Set<string>();
  async reservarPendientes(f: Date, limite: number, hasta: Date) {
    await esperar(this.lat.bd);
    const lote = [...this.datos.values()]
      .filter((r) => !r.enviado && !r.cancelado && r.fechaAviso <= f && !(r.reservadoHasta && r.reservadoHasta > f))
      .slice(0, limite);
    for (const r of lote) r.reservadoHasta = hasta;
    return lote;
  }
  async registrarEnvio(r: Recordatorio) {
    await esperar(this.lat.bd);
    const k = `${r.idRecordatorio}|${r.fechaAviso.toISOString()}`;
    if (this.envios.has(k)) return false;
    this.envios.add(k);
    return true;
  }
  async anularEnvio(r: Recordatorio) { await esperar(this.lat.bd); this.envios.delete(`${r.idRecordatorio}|${r.fechaAviso.toISOString()}`); }
}

class UsuariosConLatencia implements RepositorioUsuarios {
  private mapa: Map<number, Usuario>;
  private lat: Latencias;
  constructor(mapa: Map<number, Usuario>, lat: Latencias) { this.mapa = mapa; this.lat = lat; }
  async buscar(id: number) { await esperar(this.lat.bd); return this.mapa.get(id); }
}

function crearEscenario(n: number, lat: Latencias) {
  const repo = new RepoConLatencia(lat);
  const usuarios = new Map<number, Usuario>();
  const ahora = new Date("2026-12-04T12:00:00-04:00");
  for (let i = 1; i <= n; i++) {
    usuarios.set(i, { idUsuario: i, nombre: `Est${i}`, correo: `e${i}@uapa.edu.do`, tokenDispositivo: `tok-${i}` });
    repo.datos.set(i, {
      idRecordatorio: i, idTarea: i, idUsuario: i, tituloTarea: `Tarea ${i}`, horasAntes: 24,
      fechaAviso: new Date(ahora.getTime() - 1000), mensaje: `"Tarea ${i}" vence en 24 horas`,
      enviado: false, cancelado: false,
    });
  }
  const deps = {
    fcm: { async send() { await esperar(lat.fcm); if (lat.fcmCaido) throw new Error("FCM 503"); return "msg"; } },
    bandeja: { async agregar() { await esperar(lat.bandeja); } },
    correo: { async enviar() { await esperar(lat.smtp); } },
    recordatorios: repo,
    usuarios: new UsuariosConLatencia(usuarios, lat),
  };
  return { deps, repo, ahora };
}

/**
 * Prototipo de la propuesta del plan de acción (A2): el mismo ciclo, pero con un
 * número limitado de avisos en vuelo a la vez. No forma parte de src/ (v0.2.1).
 */
async function procesarConcurrente(
  prog: ProgramadorRecordatorios, repo: RepositorioRecordatorios, usuarios: RepositorioUsuarios,
  ahora: Date, limite: number,
): Promise<ResultadoEnvio[]> {
  const pendientes = await repo.reservarPendientes(ahora, Number.MAX_SAFE_INTEGER, new Date(ahora.getTime() + 300_000));
  const resultados: ResultadoEnvio[] = new Array(pendientes.length);
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < pendientes.length) {
      const i = siguiente++;
      const r = pendientes[i];
      try {
        const u = await usuarios.buscar(r.idUsuario);
        resultados[i] = u ? await prog.enviarAviso(r, u) : { exito: false, canal: "ninguno", detalle: "usuario no encontrado" };
      } catch (e) {
        resultados[i] = { exito: false, canal: "ninguno", detalle: String(e) };
      }
    }
  };
  await Promise.all(Array.from({ length: limite }, trabajador));
  return resultados;
}

const pct = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];

async function medir(nombre: string, n: number, lat: Latencias, concurrencia = 1) {
  const { deps, repo, ahora } = crearEscenario(n, lat);
  const prog = crearProgramadorRecordatorios(deps);

  // tiempo por aviso: se envuelve enviarAviso para registrar la duración de cada llamada
  const tiempos: number[] = [];
  const original = prog.enviarAviso.bind(prog);
  prog.enviarAviso = async (r, u) => { const t = performance.now(); const x = await original(r, u); tiempos.push(performance.now() - t); return x; };

  const t0 = performance.now();
  const res = concurrencia === 1
    ? await prog.procesarPendientes(ahora)
    : await procesarConcurrente(prog, repo, deps.usuarios, ahora, concurrencia);
  const total = performance.now() - t0;

  tiempos.sort((a, b) => a - b);
  const ok = res.filter((r) => r.exito).length;
  const porCanal = res.reduce<Record<string, number>>((acc, r) => ((acc[r.canal] = (acc[r.canal] ?? 0) + 1), acc), {});
  const porMin = (ok / total) * 60_000;
  console.log(
    `${nombre.padEnd(44)} n=${String(n).padStart(6)}  conc=${String(concurrencia).padStart(2)}  ` +
    `total=${total.toFixed(0).padStart(7)} ms  p50=${pct(tiempos, 50).toFixed(3).padStart(8)} ms  ` +
    `p95=${pct(tiempos, 95).toFixed(3).padStart(8)} ms  avisos/min=${porMin.toFixed(0).padStart(9)}  ` +
    `ok=${ok}/${n}  canales=${JSON.stringify(porCanal)}`,
  );
  return { total, porMin };
}

console.log(`=== Prueba de carga del cron · v0.2.2 · Node ${process.version} · ${new Date().toISOString()} ===`);
console.log("Latencias simuladas (escenario realista): BD 2 ms por consulta, FCM 50 ms, bandeja 3 ms, SMTP 200 ms\n");

console.log("E1. Costo propio del componente (servicios con latencia 0)");
for (const n of [1_000, 10_000, 50_000]) await medir("E1 sin latencia externa", n, { bd: 0, fcm: 0, bandeja: 0, smtp: 0 });

const real: Latencias = { bd: 2, fcm: 50, bandeja: 3, smtp: 200 };
console.log("\nE2. Latencias realistas, Firebase disponible (procesamiento secuencial actual)");
for (const n of [50, 100, 200]) await medir("E2 secuencial, push OK", n, real);

console.log("\nE3. Firebase caído: cada aviso espera el fallo de FCM y cae al plan B (bandeja local)");
await medir("E3 secuencial, FCM caído (falla rápido)", 100, { ...real, fcmCaido: true });
await medir("E3b secuencial, FCM caído (timeout 1 s)", 30, { ...real, fcm: 1000, fcmCaido: true });

console.log("\nE4. Prototipo con concurrencia limitada (propuesta A2), mismas latencias que E2");
for (const c of [5, 10, 20]) await medir("E4 concurrente, push OK", 200, real, c);
await medir("E4 concurrente, FCM caído", 100, { ...real, fcmCaido: true }, 10);
