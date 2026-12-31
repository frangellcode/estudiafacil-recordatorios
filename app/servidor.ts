// Servidor HTTP de la aplicación: entrega la página y la API JSON. Solo usa node:http.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Aplicacion } from "./aplicacion.ts";

type Cuerpo = Record<string, any>;
type Accion = (app: Aplicacion, id: number, cuerpo: Cuerpo) => unknown;

const RUTAS: [metodo: string, ruta: RegExp, accion: Accion][] = [
  ["GET", /^\/api\/estado$/, () => undefined],
  ["POST", /^\/api\/tareas$/, (app, _id, c) => app.tareas.crear(c as any)],
  ["PATCH", /^\/api\/tareas\/(\d+)$/, (app, id, c) => app.tareas.editar(id, c.fechaLimite, c.horasAntes)],
  ["POST", /^\/api\/tareas\/(\d+)\/completar$/, (app, id) => app.tareas.completar(id)],
  ["DELETE", /^\/api\/tareas\/(\d+)$/, (app, id) => app.tareas.eliminar(id)],
  ["DELETE", /^\/api\/usuarios\/(\d+)$/, (app, id) => app.tareas.eliminarUsuario(id)],
  ["POST", /^\/api\/ciclo$/, (app) => app.cron.ejecutar()],
  ["POST", /^\/api\/reloj$/, (app, _id, c) => app.reloj.adelantar(c.minutos)],
  ["POST", /^\/api\/servicios$/, (app, _id, c) => app.servicios.cambiar(c.canal, c.caido === true)],
  ["POST", /^\/api\/pico$/, (app, _id, c) => app.crearPico(c.avisos)],
];
const ARCHIVOS: Record<string, [archivo: string, tipo: string]> = {
  "/": ["index.html", "text/html"],
  "/estilos.css": ["estilos.css", "text/css"],
  "/icono.svg": ["icono.svg", "image/svg+xml"],
  "/pagina.js": ["pagina.js", "text/javascript"],
};
const CUERPO_MAX = 10_000;

class ErrorHttp extends Error {
  readonly codigo: number;
  constructor(codigo: number, mensaje: string) { super(mensaje); this.codigo = codigo; }
}

export function crearServidor(app: Aplicacion): Server {
  return createServer((peticion, respuesta) => {
    atender(app, peticion, respuesta).catch((error) => {
      responder(respuesta, error instanceof ErrorHttp ? error.codigo : 400, "application/json", JSON.stringify({ error: error.message }));
    });
  });
}

async function atender(app: Aplicacion, peticion: IncomingMessage, respuesta: ServerResponse): Promise<void> {
  const ruta = peticion.url!;
  const archivo = ARCHIVOS[ruta];
  if (archivo) return responder(respuesta, 200, archivo[1], await readFile(join(import.meta.dirname, "web", archivo[0])));
  const [, patron, accion] = RUTAS.find(([metodo, r]) => metodo === peticion.method && r.test(ruta)) ?? noExiste();
  await accion(app, Number(patron.exec(ruta)![1]), await leerCuerpo(peticion));
  // Toda respuesta trae el estado completo, así la página siempre muestra lo que hay en la base de datos.
  responder(respuesta, 200, "application/json", JSON.stringify(await app.estado()));
}

function noExiste(): never { throw new ErrorHttp(404, "La ruta no existe"); }

/** Exige JSON: así otra página web abierta en el navegador no puede enviar cambios sin permiso (CSRF). */
async function leerCuerpo(peticion: IncomingMessage): Promise<Cuerpo> {
  if (peticion.method === "GET") return {};
  if (peticion.headers["content-type"] !== "application/json") throw new ErrorHttp(415, "El contenido debe ser JSON");
  return Object(JSON.parse((await leerTexto(peticion)) || "{}"));
}

async function leerTexto(peticion: IncomingMessage): Promise<string> {
  let texto = "";
  for await (const parte of peticion) {
    texto += parte;
    if (texto.length > CUERPO_MAX) throw new ErrorHttp(413, "La petición es demasiado grande");
  }
  return texto;
}

function responder(respuesta: ServerResponse, codigo: number, tipo: string, contenido: string | Buffer): void {
  respuesta.writeHead(codigo, {
    "content-type": `${tipo}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
  });
  respuesta.end(contenido);
}
