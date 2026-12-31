// Semana VI · Arma el resumen de la ejecución de la CI (Markdown) a partir de los reportes de cada etapa.
// Uso: node ci/resumen.mjs <carpeta de reportes>   (los resultados de las etapas llegan por variables de entorno)

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "reporte";
const leer = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
const buscar = (texto, re) => re.exec(texto)?.[1];
const icono = (r) => ({ success: "✅", failure: "❌", cancelled: "⏹️", skipped: "⏭️" })[r] ?? "❔";

const pruebas = leer("pruebas.txt");
const aplicacion = leer("aplicacion.txt");
const complejidad = leer("complejidad.txt");
const mutantes = leer("mutantes.txt");
const integracion = leer("integracion.txt");

const total = buscar(pruebas, /ℹ tests (\d+)/);
const pasan = buscar(pruebas, /ℹ pass (\d+)/);
const fallan = buscar(pruebas, /ℹ fail (\d+)/);
const cobertura = /all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/.exec(pruebas);
const umbralesCobertura = [...pruebas.matchAll(/Error: ([\d.]+% \w+ coverage does not meet threshold of [\d.]+%)/g)].map((m) => m[1]);
const ccMax = buscar(complejidad, /CC máxima: (\d+)/);
const ccMedia = buscar(complejidad, /CC media: ([\d.]+)/);
const mutacion = buscar(mutantes, /Puntuación de mutación: ([\d.]+ %)/);
const vivos = buscar(mutantes, /vivos: (\d+ \([^)]*\))/);

const e = process.env;
const filas = [
  ["1 · Integración del cambio", e.ETAPA_INTEGRACION, "Dependencias fijadas y verificación de tipos (tsc)", "Sin errores de compilación"],
  ["2 · Pruebas", e.ETAPA_PRUEBAS, total ? `${pasan} de ${total} pruebas pasan · ${fallan} fallan` : "sin datos", "0 pruebas fallidas"],
  ["2 · Cobertura (líneas / ramas / funciones)", e.ETAPA_PRUEBAS, cobertura ? `${cobertura[1]} / ${cobertura[2]} / ${cobertura[3]} %` : "sin datos", "100 / 100 / 100 %"],
  ["2 · Aplicación con PostgreSQL", e.ETAPA_APLICACION, buscar(aplicacion, /ℹ tests (\d+)/) ? `${buscar(aplicacion, /ℹ pass (\d+)/)} de ${buscar(aplicacion, /ℹ tests (\d+)/)} pruebas pasan` : "sin datos", "0 pruebas fallidas; cobertura ≥ 95 %"],
  ["3 · Complejidad ciclomática", e.ETAPA_CALIDAD, ccMax ? `máxima ${ccMax} · media ${ccMedia}` : "sin datos", "Ninguna función con CC > 5"],
  ["3 · Mutación", e.ETAPA_CALIDAD, mutacion ? `${mutacion} · vivos: ${vivos}` : "sin datos", "≥ 90 %"],
];

const ok = [e.ETAPA_INTEGRACION, e.ETAPA_PRUEBAS, e.ETAPA_APLICACION, e.ETAPA_CALIDAD].every((r) => r === "success");
console.log(`## ${ok ? "✅ El cambio se puede integrar" : "❌ El cambio NO se puede integrar"}\n`);
console.log("```\n" + integracion.split("\n").slice(0, 3).join("\n") + "\n```\n");
console.log("| Etapa | Estado | Resultado obtenido | Criterio |\n|---|:---:|---|---|");
for (const [etapa, r, valor, criterio] of filas) console.log(`| ${etapa} | ${icono(r)} | ${valor} | ${criterio} |`);
if (umbralesCobertura.length) console.log(`\n**Umbrales de cobertura no cumplidos:**\n${umbralesCobertura.map((u) => `- ${u}`).join("\n")}`);
const fallidas = [...pruebas.matchAll(/^\s*✖ (.+?) \(/gm)].map((m) => m[1]);
if (fallidas.length) console.log(`\n**Pruebas que fallan:**\n${[...new Set(fallidas)].map((f) => `- ${f}`).join("\n")}`);
