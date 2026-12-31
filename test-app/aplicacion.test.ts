// AP-01 a AP-04: la aplicación completa por HTTP, con el SQL real.
// Sin BD_URL usa PostgreSQL integrado (PGlite); con BD_URL, un servidor PostgreSQL (así corre en la CI).
// Con BD_URL borra el esquema public de esa base de datos.

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

import { crearAplicacion } from "../app/aplicacion.ts";
import type { Aplicacion } from "../app/aplicacion.ts";
import { crearServidor } from "../app/servidor.ts";
import { RecordatoriosPostgres } from "../app/datos/repositorios.ts";

const url = process.env.BD_URL;
const HORA = 3_600_000;
let app: Aplicacion, servidor: Server, base: string;

async function pedir(metodo: string, ruta: string, cuerpo?: unknown, tipo = "application/json") {
  const r = await fetch(base + ruta, { method: metodo, headers: { "content-type": tipo }, body: metodo === "GET" ? undefined : typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo ?? {}) });
  return { codigo: r.status, datos: await r.json() as any };
}
const enHoras = (h: number) => new Date(app.reloj.ahora() + h * HORA).toISOString();
async function crear(cambios = {}) {
  const r = await pedir("POST", "/api/tareas", { idUsuario: 1, titulo: "Informe", materia: "Software II", fechaLimite: enHoras(48), horasAntes: 24, ...cambios });
  return { ...r, id: r.datos.tareas?.at(-1)?.id as number };
}
const adelantar = (horas: number) => pedir("POST", "/api/reloj", { minutos: horas * 60 });
const ciclo = () => pedir("POST", "/api/ciclo");

before(async () => {
  if (url) {
    const c = new pg.Client(url);
    await c.connect();
    await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
    await c.end();
  }
  app = await crearAplicacion({ url });
  servidor = crearServidor(app);
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  app.servicios.caidos.clear();
  await app.bd.query("DELETE FROM tareas");
  await app.bd.query("DELETE FROM recordatorios");
  await app.bd.query("DELETE FROM buzon_simulado");
  await app.bd.query("UPDATE usuarios SET eliminado_en = NULL");
});
after(async () => { servidor.close(); servidor.closeAllConnections(); await app.cerrar(); });

describe("AP-01 · flujo de una tarea y su aviso", () => {
  it("AP-01.1 crear una tarea programa el aviso y sale una sola vez cuando le toca", async () => {
    const { datos } = await crear();
    assert.equal(datos.indicadores.programados, 1);
    assert.equal((await ciclo()).datos.buzon.length, 0); // todavía no
    await adelantar(25);
    await ciclo();
    const { datos: fin } = await ciclo();
    assert.deepEqual(fin.buzon.map((m: any) => [m.canal, m.mensaje]), [["push-fcm", '"Informe" vence en 24 horas']]);
    assert.equal(fin.tareas[0].canal, "push-fcm");
    assert.equal(fin.ciclos[1].entregados, 1);
  });
  it("AP-01.2 cambiar la fecha reprograma el aviso", async () => {
    const { id } = await crear();
    const { datos } = await pedir("PATCH", `/api/tareas/${id}`, { fechaLimite: enHoras(100), horasAntes: 2 });
    assert.equal(datos.tareas[0].horasAntes, 2);
    await adelantar(25);
    assert.equal((await ciclo()).datos.buzon.length, 0);
  });
  it("AP-01.3 completar o eliminar una tarea cancela su aviso", async () => {
    const { id } = await crear();
    const { datos } = await pedir("POST", `/api/tareas/${id}/completar`);
    assert.deepEqual([datos.tareas[0].completada, datos.tareas[0].cancelado], [true, true]);
    assert.equal((await pedir("PATCH", `/api/tareas/${id}`, { fechaLimite: enHoras(9), horasAntes: 1 })).codigo, 400);
    assert.equal((await pedir("DELETE", `/api/tareas/${id}`)).datos.tareas.length, 0);
    await adelantar(25);
    assert.equal((await ciclo()).datos.buzon.length, 0);
  });
});

describe("AP-02 · fallas", () => {
  it("AP-02.1 con Firebase caído llega un solo aviso por la notificación local", async () => {
    await crear();
    await pedir("POST", "/api/servicios", { canal: "push-fcm", caido: true });
    await adelantar(25);
    assert.deepEqual((await ciclo()).datos.buzon.map((m: any) => m.canal), ["notificacion-local"]);
    const { datos } = await pedir("POST", "/api/servicios", { canal: "push-fcm", caido: false });
    assert.equal(datos.servicios[0].caido, false);
  });
  it("AP-02.2 con Firebase y la bandeja caídos, llega por correo", async () => {
    await crear({ idUsuario: 2 });
    app.servicios.caidos.add("push-fcm").add("notificacion-local");
    await adelantar(25);
    assert.deepEqual((await ciclo()).datos.buzon.map((m: any) => [m.canal, m.destinatario]), [["correo", "luis@ejemplo.test"]]);
  });
  it("AP-02.3 si todo falla, el aviso cuenta un intento y sale cuando el servicio vuelve", async () => {
    await crear();
    for (const c of ["push-fcm", "notificacion-local", "correo"] as const) app.servicios.caidos.add(c);
    await adelantar(25);
    assert.equal((await ciclo()).datos.tareas[0].intentos, 1);
    app.servicios.caidos.clear();
    await pedir("POST", "/api/reloj", { minutos: 1 });
    assert.equal((await ciclo()).datos.buzon.length, 1);
  });
  it("AP-02.4 un envío interrumpido por una caída se retoma a los 5 minutos (NC-11)", async () => {
    await crear();
    await adelantar(25);
    const repo = new RecordatoriosPostgres(app.bd);
    const t = app.reloj.ahora(), en = (min: number) => new Date(t + min * 60_000);
    const [r] = await repo.reservarPendientes(en(0), 500, en(5));
    assert.equal(await repo.registrarEnvio(r, en(0), en(-5)), true);
    assert.equal(await repo.registrarEnvio(r, en(4), en(-1)), false); // en curso
    assert.equal((await ciclo()).datos.buzon.length, 0);
    await pedir("POST", "/api/reloj", { minutos: 6 });
    assert.equal((await ciclo()).datos.buzon.length, 1);
  });
  it("AP-02.5 el aviso de un estudiante eliminado se cancela en el primer ciclo (A7)", async () => {
    await crear();
    assert.deepEqual((await pedir("DELETE", "/api/usuarios/1")).datos.usuarios.map((u: any) => u.nombre), ["Luis"]);
    await adelantar(25);
    const { datos } = await ciclo();
    assert.deepEqual([datos.indicadores.cancelados, datos.buzon.length], [1, 0]);
    assert.equal((await crear()).codigo, 400);
  });
});

describe("AP-03 · datos inválidos y servidor", () => {
  it("AP-03.1 rechaza datos inválidos sin guardar nada", async () => {
    for (const malo of [{ titulo: " " }, { titulo: 5 }, { materia: "x".repeat(121) }, { fechaLimite: "ayer" }, { fechaLimite: enHoras(-1) }, { horasAntes: 0 }, { horasAntes: 169 }, { idUsuario: 99 }]) {
      const { codigo, datos } = await crear(malo);
      assert.equal(codigo, 400, JSON.stringify(malo));
      assert.ok(datos.error);
    }
    const { datos } = await pedir("GET", "/api/estado");
    assert.deepEqual([datos.tareas.length, datos.indicadores.programados], [0, 0]);
  });
  it("AP-03.2 rechaza operaciones que no existen", async () => {
    const casos: [string, string, unknown, number][] = [
      ["DELETE", "/api/tareas/999999", {}, 400], ["POST", "/api/servicios", { canal: "fax", caido: true }, 400],
      ["POST", "/api/reloj", { minutos: -5 }, 400], ["POST", "/api/pico", { avisos: 1e9 }, 400],
      ["POST", "/api/tareas", "{mal", 400], ["GET", "/api/otra", undefined, 404], ["POST", "/../package.json", {}, 404],
      ["POST", "/api/tareas", { titulo: "x".repeat(20_000) }, 413],
    ];
    for (const [m, r, c, esperado] of casos) assert.equal((await pedir(m, r, c)).codigo, esperado, `${m} ${r}`);
    assert.equal((await pedir("POST", "/api/ciclo", "{}", "text/plain")).codigo, 415);
    assert.equal((await fetch(base + "/api/ciclo", { method: "POST", headers: { "content-type": "application/json" } })).status, 200);
  });
  it("AP-03.3 entrega la página con una política de seguridad de contenido", async () => {
    for (const [ruta, tipo] of [["/", "text/html"], ["/estilos.css", "text/css"], ["/pagina.js", "text/javascript"]]) {
      const r = await fetch(base + ruta);
      assert.match(r.headers.get("content-type")!, new RegExp(tipo));
      assert.match(r.headers.get("content-security-policy")!, /default-src 'self'/);
      await r.text();
    }
  });
});

describe("AP-04 · cron, carga y reinicio", () => {
  it("AP-04.1 el cron ejecuta ciclos solo, sin solaparlos, y conserva los últimos 8", async () => {
    await app.crearPico(20);
    assert.equal(app.cron.ejecutar(), app.cron.ejecutar());
    assert.equal(app.cron.ocupado, true);
    await app.cron.ejecutar();
    app.cron.iniciar(5, (e) => assert.fail(String(e)));
    await new Promise((r) => setTimeout(r, 400));
    await app.cron.detener();
    assert.equal(app.cron.ciclos.length, 8);
    const { datos } = await pedir("GET", "/api/estado");
    assert.deepEqual([datos.indicadores.entregas, datos.indicadores.vencidos], [20, 0]);
  });
  it("AP-04.2 un pico mayor que un lote sale completo en un ciclo", async () => {
    await pedir("POST", "/api/pico", { avisos: 600 });
    const { datos } = await ciclo();
    assert.deepEqual([datos.ciclos[0].entregados, datos.indicadores.entregas], [600, 600]);
  });
  it("AP-04.3 un error del ciclo se informa y no detiene el cron", async () => {
    const errores: unknown[] = [];
    const query = app.bd.query;
    app.bd.query = async () => { throw new Error("sin base de datos"); };
    app.cron.iniciar(5, (e) => errores.push(e));
    await new Promise((r) => setTimeout(r, 60));
    await app.cron.detener();
    app.bd.query = query;
    assert.ok(errores.length > 1);
  });
  it("AP-04.4 al reiniciar se conservan las tareas y el reloj", async () => {
    const carpeta = mkdtempSync(join(tmpdir(), "ef-"));
    try {
      const a = await crearAplicacion({ carpeta });
      await a.reloj.adelantar(600);
      await a.tareas.crear({ idUsuario: 1, titulo: "Persistente", materia: "SII", fechaLimite: new Date(a.reloj.ahora() + 48 * HORA).toISOString(), horasAntes: 24 });
      await a.cerrar();
      const b = await crearAplicacion({ carpeta });
      const e = await b.estado();
      assert.deepEqual([e.tareas.length, e.usuarios.length], [1, 2]);
      assert.ok(b.reloj.ahora() - Date.now() > 9 * HORA);
      await b.cerrar();
    } finally { rmSync(carpeta, { recursive: true, force: true }); }
  });
});
