// Semana VII · Gestión de configuración: verifica que el cambio respete las convenciones del
// repositorio (CONTRIBUTING.md) antes de integrarlo.
//   1. La rama de trabajo usa un prefijo de la estrategia de ramas.
//   2. Cada commit del pull request tiene un mensaje técnico con el formato tipo(alcance): descripción.
// Uso: node ci/convenciones.mjs <rama> <commit base>
//   (en la CI: rama = github.head_ref, base = origin/main)

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PREFIJOS = ["evolutivo", "correctivo", "perfectivo", "adaptativo", "proceso", "version"];
export const TIPOS = ["feat", "fix", "refactor", "perf", "test", "docs", "ci", "build", "chore", "revert"];

const RAMA = new RegExp(`^(${PREFIJOS.join("|")})/[A-Za-z0-9][A-Za-z0-9.-]*$`);
const COMMIT = new RegExp(`^(${TIPOS.join("|")})(\\([A-Za-z0-9-]+\\))?!?: \\S.{9,}$`);

export const ramaValida = (rama) => RAMA.test(rama);
/** Los merges los genera git o GitHub y no siguen el formato; se aceptan tal cual. */
export const commitValido = (asunto) => asunto.startsWith("Merge ") || COMMIT.test(asunto);

function asuntosDesde(base) {
  const salida = execFileSync("git", ["log", "--format=%h %s", `${base}..HEAD`], { encoding: "utf8" });
  return salida.split("\n").filter(Boolean).map((l) => ({ hash: l.slice(0, l.indexOf(" ")), asunto: l.slice(l.indexOf(" ") + 1) }));
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) {
  const [rama, base = "origin/main"] = process.argv.slice(2);
  const errores = [];
  console.log(`Rama: ${rama}`);
  if (!ramaValida(rama)) errores.push(`la rama "${rama}" no usa un prefijo permitido (${PREFIJOS.join("/, ")}/)`);
  for (const { hash, asunto } of asuntosDesde(base)) {
    const ok = commitValido(asunto);
    console.log(`${ok ? "✔" : "✖"} ${hash} ${asunto}`);
    if (!ok) errores.push(`el commit ${hash} no sigue el formato tipo(alcance): descripción`);
  }
  if (errores.length) {
    console.log(`\n✖ CONVENCIONES NO CUMPLIDAS:\n${errores.map((e) => `  - ${e}`).join("\n")}`);
    process.exitCode = 1;
  } else console.log("\n✔ Rama y mensajes de commit cumplen las convenciones");
}
