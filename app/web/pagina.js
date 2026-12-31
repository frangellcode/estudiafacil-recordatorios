// Pantalla de EstudiaFácil. Los textos se insertan con textContent, nunca como HTML.

const $ = (id) => document.getElementById(id);
const CANALES = { "push-fcm": "Push (Firebase)", "notificacion-local": "Notificación local", correo: "Correo" };
const fecha = new Intl.DateTimeFormat("es-DO", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const hora = new Intl.DateTimeFormat("es-DO", { hour: "numeric", minute: "2-digit" });
const numero = new Intl.NumberFormat("es-DO");
const cuando = (iso) => fecha.format(new Date(iso));

/** Crea un elemento con su texto o sus hijos. */
function crear(etiqueta, clase, ...contenido) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  e.append(...contenido);
  return e;
}
function boton(texto, alPulsar, clase = "") {
  const b = crear("button", clase, texto);
  b.type = "button";
  b.addEventListener("click", alPulsar);
  return b;
}
/** Valor para un input datetime-local en la hora de esta computadora. */
function paraInput(iso) {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

let ocultar;
function avisar(texto, error = false) {
  $("mensaje").textContent = texto;
  $("mensaje").classList.toggle("error", error);
  $("mensaje").hidden = false;
  clearTimeout(ocultar);
  ocultar = setTimeout(() => { $("mensaje").hidden = true; }, 5000);
}

/** Llama a la API y repinta con el estado que devuelve. Devuelve el estado o undefined si falló. */
async function pedir(metodo, ruta, cuerpo, exito) {
  try {
    const r = await fetch(`/api/${ruta}`, metodo === "GET" ? {} : { method: metodo, headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo ?? {}) });
    const datos = await r.json();
    if (!r.ok) throw new Error(datos.error);
    pintar(datos);
    if (exito) avisar(typeof exito === "function" ? exito(datos) : exito);
    return datos;
  } catch (e) {
    avisar(e instanceof TypeError ? "No hay conexión con el servidor" : e.message, true);
  }
}

function estadoAviso(t) {
  if (t.enviado) return ["enviado", `Aviso enviado por ${CANALES[t.canal].toLowerCase()}`];
  if (t.cancelado) return ["cancelado", "Aviso cancelado"];
  if (t.intentos >= 5) return ["fallo", "No se pudo entregar después de 5 intentos"];
  if (t.intentos > 0) return ["fallo", `Sin entregar, ${t.intentos} de 5 intentos`];
  return ["", `Aviso: ${cuando(t.fechaAviso)}, ${t.horasAntes} h antes`];
}

function filaTarea(t) {
  const [clase, texto] = estadoAviso(t);
  const li = crear("li", t.completada ? "completada" : "",
    crear("span", "titulo", t.titulo),
    crear("span", "nota", `${t.materia} · ${t.estudiante} · vence ${cuando(t.fechaLimite)}`),
    crear("span", `estado ${clase}`, texto));
  const acciones = crear("div", "botones");
  if (!t.completada) {
    acciones.append(boton("Cambiar fecha", () => editar(t)),
      boton("Completar", () => pedir("POST", `tareas/${t.id}/completar`, {}, "Tarea completada")));
  }
  acciones.append(boton("Eliminar", () => pedir("DELETE", `tareas/${t.id}`, {}, "Tarea eliminada")));
  for (const b of acciones.children) b.setAttribute("aria-label", `${b.textContent}: ${t.titulo}`);
  li.append(acciones);
  return li;
}

let anterior = "";
function pintar(e) {
  $("reloj").textContent = `Hora del sistema: ${cuando(e.ahora)}`;
  const { ahora: _ahora, ...resto } = e;
  const actual = JSON.stringify(resto);
  if (actual === anterior) return; // sin cambios: no se toca la página ni el foco
  anterior = actual;

  const elegido = $("nueva").idUsuario.value;
  $("nueva").idUsuario.replaceChildren(...e.usuarios.map((u) => new Option(u.nombre, u.id)));
  if (e.usuarios.some((u) => String(u.id) === elegido)) $("nueva").idUsuario.value = elegido;

  $("lista").replaceChildren(...(e.tareas.length ? e.tareas.map(filaTarea) : [crear("li", "nota", "Todavía no hay tareas.")]));
  $("buzon").replaceChildren(...(e.buzon.length ? e.buzon.map((m) => crear("li", "",
    crear("span", "canal", CANALES[m.canal]), crear("span", "", m.mensaje),
    crear("span", "nota", `${m.destinatario} · ${cuando(m.fecha)}`))) : [crear("li", "nota", "Todavía no ha llegado ningún aviso.")]));

  $("servicios").replaceChildren(...e.servicios.map((s) => {
    const b = boton(`${CANALES[s.canal]}: ${s.caido ? "caído" : "funciona"}`,
      () => pedir("POST", "servicios", { canal: s.canal, caido: !s.caido }), s.caido ? "caido" : "");
    b.title = s.caido ? "Pulsa para restaurarlo" : "Pulsa para simular una caída";
    return b;
  }));
  $("usuarios").replaceChildren(...e.usuarios.map((u) => boton(`Eliminar a ${u.nombre}`,
    () => pedir("DELETE", `usuarios/${u.id}`, {}, `${u.nombre} se eliminó. Sus avisos se cancelan cuando les toque salir.`))));

  const i = e.indicadores;
  $("indicadores").replaceChildren(...[["Programados", i.programados], ["En cola", i.vencidos], ["Enviados", i.enviados], ["Cancelados", i.cancelados], ["Entregas", i.entregas]]
    .map(([nombre, valor]) => crear("div", "", crear("dt", "", nombre), crear("dd", "", numero.format(valor)))));
  $("ciclos").replaceChildren(...e.ciclos.map((c) => crear("tr", "",
    ...[hora.format(new Date(c.hora)), numero.format(c.procesados), numero.format(c.entregados), numero.format(c.sinEntregar), `${(c.duracionMs / 1000).toFixed(2)} s`]
      .map((v) => crear("td", "", v)))));
  $("motor").textContent = `Base de datos: ${e.motor}`;
}

const datosDe = (f) => ({ fechaLimite: new Date(f.fechaLimite.value).toISOString(), horasAntes: Number(f.horasAntes.value) });
const resumenCiclo = (e) => {
  const c = e.ciclos[0];
  return c.procesados ? `Ciclo terminado: ${numero.format(c.entregados)} de ${numero.format(c.procesados)} avisos entregados en ${(c.duracionMs / 1000).toFixed(1)} s` : "Ciclo terminado: no había avisos por enviar";
};

$("nueva").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (await pedir("POST", "tareas", { idUsuario: Number(f.idUsuario.value), titulo: f.titulo.value, materia: f.materia.value, ...datosDe(f) }, "Tarea agregada")) {
    f.titulo.value = "";
    f.titulo.focus();
  }
});

let enEdicion;
function editar(t) {
  enEdicion = t.id;
  const f = $("edicion").querySelector("form");
  f.fechaLimite.value = paraInput(t.fechaLimite);
  f.horasAntes.value = t.horasAntes;
  $("edicion").returnValue = "";
  $("edicion").showModal();
}
$("edicion").addEventListener("close", () => {
  if ($("edicion").returnValue === "guardar") pedir("PATCH", `tareas/${enEdicion}`, datosDe($("edicion").querySelector("form")), "Fecha cambiada");
});

for (const b of document.querySelectorAll("[data-minutos]")) {
  b.addEventListener("click", () => pedir("POST", "reloj", { minutos: Number(b.dataset.minutos) }, "Reloj adelantado"));
}
$("ciclo").addEventListener("click", () => pedir("POST", "ciclo", {}, resumenCiclo));
$("pico").addEventListener("click", async (ev) => {
  ev.target.disabled = true;
  if (await pedir("POST", "pico", { avisos: 3000 })) await pedir("POST", "ciclo", {}, resumenCiclo);
  ev.target.disabled = false;
});

async function iniciar() {
  const e = await pedir("GET", "estado");
  if (e) $("nueva").fechaLimite.value = paraInput(new Date(new Date(e.ahora).getTime() + 3 * 86_400_000).setHours(23, 59, 0, 0));
  setInterval(() => pedir("GET", "estado"), 2000);
}
iniciar();
