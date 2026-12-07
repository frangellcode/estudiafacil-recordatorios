// Métricas de producto del componente: tamaño (LOC/SLOC), complejidad ciclomática
// por función (McCabe), WMC por clase y acoplamiento entre módulos (Ca, Ce, I).
// Usa el compilador de TypeScript para recorrer el árbol sintáctico real.
//
// Uso: node metricas/producto.mjs <carpeta src> [etiqueta]

import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname, resolve } from "node:path";
import { execSync } from "node:child_process";

const require = createRequire(import.meta.url);
// Semana VI: primero el TypeScript del proyecto (devDependencies, versión fija para la CI);
// si no está instalado, el global (npm i -g typescript) como en la Unidad IV.
const tsPath = [resolve("node_modules/typescript"), join(execSync("npm root -g").toString().trim(), "typescript"),
  "/usr/local/lib/node_modules/typescript"].find((p) => existsSync(p));
const ts = require(tsPath);

const raiz = resolve(process.argv[2] ?? "src");
const etiqueta = process.argv[3] ?? raiz;

const archivos = [];
(function recorrer(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) recorrer(p);
    else if (p.endsWith(".ts")) archivos.push(p);
  }
})(raiz);
archivos.sort();

// ---------- tamaño ----------
function contarLineas(texto) {
  let total = 0, blancas = 0, comentarios = 0, enBloque = false;
  for (const linea of texto.split("\n")) {
    total++;
    const t = linea.trim();
    if (enBloque) { comentarios++; if (t.includes("*/")) enBloque = false; continue; }
    if (t === "") { blancas++; continue; }
    if (t.startsWith("//")) { comentarios++; continue; }
    if (t.startsWith("/*")) { comentarios++; if (!t.includes("*/")) enBloque = true; continue; }
  }
  if (texto.endsWith("\n")) { total--; blancas--; }
  return { total, sloc: total - blancas - comentarios, comentarios };
}

// ---------- complejidad ciclomática ----------
const esFuncion = (n) =>
  ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) ||
  ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n);

function puntosDecision(cuerpo) {
  let d = 0;
  (function visitar(n) {
    if (n !== cuerpo && esFuncion(n)) return; // las funciones anidadas se miden aparte
    switch (n.kind) {
      case ts.SyntaxKind.IfStatement:
      case ts.SyntaxKind.ConditionalExpression:
      case ts.SyntaxKind.ForStatement:
      case ts.SyntaxKind.ForInStatement:
      case ts.SyntaxKind.ForOfStatement:
      case ts.SyntaxKind.WhileStatement:
      case ts.SyntaxKind.DoStatement:
      case ts.SyntaxKind.CaseClause:
      case ts.SyntaxKind.CatchClause:
        d++; break;
      case ts.SyntaxKind.BinaryExpression: {
        const op = n.operatorToken.kind;
        if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken ||
            op === ts.SyntaxKind.QuestionQuestionToken) d++;
        break;
      }
    }
    ts.forEachChild(n, visitar);
  })(cuerpo);
  return d;
}

function nombreDe(n, sf) {
  if (n.name) return n.name.getText(sf);
  if (ts.isConstructorDeclaration(n)) return "constructor";
  if (ts.isVariableDeclaration(n.parent)) return n.parent.name.getText(sf);
  return "(anónima)";
}

const funciones = [];
const modulos = new Map(); // ruta relativa -> { importa:Set, sloc }

for (const archivo of archivos) {
  const texto = readFileSync(archivo, "utf8");
  const sf = ts.createSourceFile(archivo, texto, ts.ScriptTarget.Latest, true);
  const rel = relative(raiz, archivo);
  const importa = new Set();
  let clases = 0, interfaces = 0;

  (function visitar(n, clase) {
    if (ts.isImportDeclaration(n)) {
      const destino = n.moduleSpecifier.text;
      if (destino.startsWith(".")) importa.add(relative(raiz, resolve(dirname(archivo), destino)));
    }
    if (ts.isClassDeclaration(n)) { clases++; clase = n.name?.getText(sf); }
    if (ts.isInterfaceDeclaration(n)) interfaces++;
    if (esFuncion(n) && n.body) {
      const ini = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
      const fin = sf.getLineAndCharacterOfPosition(n.getEnd()).line + 1;
      funciones.push({
        modulo: rel, clase: ts.isArrowFunction(n) && !ts.isPropertyDeclaration(n.parent) ? null : clase,
        nombre: nombreDe(n, sf), cc: 1 + puntosDecision(n), lineas: fin - ini + 1,
      });
    }
    ts.forEachChild(n, (h) => visitar(h, clase));
  })(sf, null);

  modulos.set(rel, { importa, ...contarLineas(texto), clases, interfaces });
}

// ---------- salida ----------
console.log(`=== Métricas de producto: ${etiqueta} ===`);
console.log(`Fecha: ${new Date().toISOString()}  ·  Node ${process.version}  ·  TypeScript ${ts.version}\n`);

console.log("1) Tamaño por módulo");
console.log("módulo".padEnd(36) + "líneas  SLOC  coment.  clases  interfaces");
let tot = { total: 0, sloc: 0, comentarios: 0 };
for (const [m, d] of modulos) {
  console.log(m.padEnd(36) + String(d.total).padStart(6) + String(d.sloc).padStart(6) +
    String(d.comentarios).padStart(9) + String(d.clases).padStart(8) + String(d.interfaces).padStart(12));
  tot.total += d.total; tot.sloc += d.sloc; tot.comentarios += d.comentarios;
}
console.log("TOTAL".padEnd(36) + String(tot.total).padStart(6) + String(tot.sloc).padStart(6) + String(tot.comentarios).padStart(9));
console.log(`Densidad de comentarios: ${(100 * tot.comentarios / tot.total).toFixed(1)} %\n`);

console.log("2) Complejidad ciclomática (McCabe) por función");
console.log("módulo".padEnd(36) + "función".padEnd(42) + "CC  líneas");
for (const f of [...funciones].sort((a, b) => b.cc - a.cc)) {
  const nombre = (f.clase ? `${f.clase}.` : "") + f.nombre;
  console.log(f.modulo.padEnd(36) + nombre.slice(0, 41).padEnd(42) + String(f.cc).padStart(2) + String(f.lineas).padStart(8));
}
const ccs = funciones.map((f) => f.cc);
console.log(`Funciones: ${ccs.length}  ·  CC media: ${(ccs.reduce((a, b) => a + b, 0) / ccs.length).toFixed(2)}  ·  CC máxima: ${Math.max(...ccs)}  ·  funciones con CC > 10: ${ccs.filter((c) => c > 10).length}\n`);

console.log("3) WMC (suma de CC de los métodos) por clase");
const wmc = new Map();
for (const f of funciones) if (f.clase) wmc.set(f.clase, (wmc.get(f.clase) ?? [0, 0]).map((v, i) => v + (i === 0 ? f.cc : 1)));
for (const [c, [suma, n]] of wmc) console.log(`${c.padEnd(30)} WMC=${String(suma).padStart(3)}  métodos=${n}`);

console.log("\n4) Acoplamiento entre módulos (Martin): Ce = dependencias salientes, Ca = entrantes, I = Ce/(Ca+Ce)");
console.log("módulo".padEnd(36) + "Ce  Ca     I");
for (const [m, d] of modulos) {
  const ce = d.importa.size;
  const ca = [...modulos.values()].filter((o) => o.importa.has(m.replace(/\.ts$/, ".ts"))).length;
  const i = ce + ca === 0 ? 0 : ce / (ce + ca);
  console.log(m.padEnd(36) + String(ce).padStart(2) + String(ca).padStart(4) + i.toFixed(2).padStart(6));
}

// ---------- umbral de calidad (Semana VI, integración continua) ----------
// Con CC_MAX definido, el script falla (código 1) si alguna función pasa del umbral.
// La CI lo usa con CC_MAX=5, la meta que se fijó para A3 en la Unidad IV.
const ccMax = Number(process.env.CC_MAX);
if (ccMax) {
  const excedidas = funciones.filter((f) => f.cc > ccMax);
  if (excedidas.length > 0) {
    console.log(`\n✖ UMBRAL NO CUMPLIDO: ${excedidas.length} función(es) con CC > ${ccMax}`);
    for (const f of excedidas) console.log(`  ${f.modulo} · ${f.nombre} · CC=${f.cc}`);
    process.exitCode = 1;
  } else {
    console.log(`\n✔ Umbral cumplido: ninguna función supera CC ${ccMax}`);
  }
}
