// Unidad V · Mantenimiento evolutivo de enviarAviso() (acciones A3 y A4 del plan de la Unidad IV).
// MT-01: pruebas de caracterización. Fijan el comportamiento observable de enviarAviso() ANTES
//        de refactorizarlo, para comprobar después que la refactorización no lo cambió.
// MT-02: pruebas nuevas para los mutantes que sobrevivieron en la Unidad IV (M06, M11, M13, M17).

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ProgramadorRecordatorios } from "../../src/ProgramadorRecordatorios.ts";
import { CanalCorreo } from "../../src/canales/CanalCorreo.ts";
import { RepoMemoria, UsuariosMemoria, CanalEspia, CorreoFalso, ana, fechaLimite, horas } from "../dobles.ts";

const crear = (canales = [new CanalEspia("push")], repo = new RepoMemoria()) =>
  ({ p: new ProgramadorRecordatorios(canales, repo, new UsuariosMemoria([ana])), repo });

// ======================================================================
describe("MT-01 · Caracterización de enviarAviso() antes del refactor", () => {
  it("MT-01.1 los motivos de fallo se acumulan en el orden de los canales, separados por ' | '", async () => {
    const { p } = crear([
      new CanalEspia("push", true, "error"),
      new CanalEspia("local", false),
      new CanalEspia("correo", true, "rechaza"),
    ]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    assert.deepEqual(await p.enviarAviso(r, ana), {
      exito: false, canal: "ninguno",
      detalle: "push: push lanzó una excepción | correo: destinatario rechazado",
    });
    assert.equal(r.enviado, false);
  });

  it("MT-01.2 cuando un canal entrega, los siguientes no se consultan ni se llaman", async () => {
    const a = new CanalEspia("A"), b = new CanalEspia("B");
    const { p } = crear([a, b]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    await p.enviarAviso(r, ana);
    assert.equal(b.consultasDisponibilidad, 0);
    assert.equal(b.llamadas, 0);
  });

  it("MT-01.3 una entrega exitosa devuelve el resultado del canal y persiste enviado + canalUsado una sola vez", async () => {
    const { p, repo } = crear([new CanalEspia("A", true, "error"), new CanalEspia("B")]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    const antes = repo.escrituras;
    assert.deepEqual(await p.enviarAviso(r, ana), { exito: true, canal: "B" });
    assert.equal(repo.escrituras - antes, 1);
    assert.equal(repo.datos.get(r.idRecordatorio)?.enviado, true);
    assert.equal(repo.datos.get(r.idRecordatorio)?.canalUsado, "B");
  });

  it("MT-01.4 si la BD falla después de entregar, informa éxito con el detalle y no prueba otro canal (NC-06)", async () => {
    const b = new CanalEspia("B");
    const { p, repo } = crear([new CanalEspia("A"), b]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    repo.fallarAlGuardar = true;
    assert.deepEqual(await p.enviarAviso(r, ana), {
      exito: true, canal: "A",
      detalle: "entregado, pero no se pudo guardar el estado: PostgreSQL: conexión perdida",
    });
    assert.equal(b.llamadas, 0);
  });

  it("MT-01.5 los avisos cancelados o ya enviados devuelven su motivo sin consultar canales (NC-05)", async () => {
    const canal = new CanalEspia("A");
    const { p } = crear([canal]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    assert.deepEqual(await p.enviarAviso({ ...r, cancelado: true }, ana),
      { exito: false, canal: "ninguno", detalle: "recordatorio cancelado" });
    assert.deepEqual(await p.enviarAviso({ ...r, enviado: true }, ana),
      { exito: false, canal: "ninguno", detalle: "recordatorio ya enviado" });
    assert.equal(canal.consultasDisponibilidad, 0);
  });
});

// ======================================================================
describe("MT-02 · Pruebas para los mutantes vivos de la Unidad IV", () => {
  it("MT-02.1 (M13) reprogramar sin indicar horas conserva la anticipación guardada (48 h)", async () => {
    const { p } = crear();
    const r = await p.programarAviso(10, 1, "Proyecto final", fechaLimite, 48);
    const nueva = new Date(fechaLimite.getTime() + horas(72));
    await p.reprogramarAviso(r.idRecordatorio, nueva);
    assert.equal(nueva.getTime() - r.fechaAviso.getTime(), horas(48));
    assert.equal(r.mensaje, '"Proyecto final" vence en 48 horas');
  });

  it("MT-02.2 (M17) CanalCorreo rechaza un dominio sin extensión (ana@uapa)", () => {
    const c = new CanalCorreo(new CorreoFalso());
    assert.equal(c.estaDisponible({ ...ana, correo: "ana@uapa" }), false);
    assert.equal(c.estaDisponible({ ...ana, correo: "ana@uapa.edu.do" }), true);
  });

  it("MT-02.3 (M11) un rechazo sin detalle queda registrado como 'rechazado'", async () => {
    const { p } = crear([new CanalEspia("push", true, "rechazaSinDetalle")]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    assert.equal((await p.enviarAviso(r, ana)).detalle, "push: rechazado");
  });

  it("MT-02.4 (M06) cancelar un aviso ya cancelado no vuelve a escribir en la BD", async () => {
    const { p, repo } = crear();
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    await p.cancelarAviso(r.idRecordatorio);
    const antes = repo.escrituras;
    assert.equal(await p.cancelarAviso(r.idRecordatorio), true);
    assert.equal(repo.escrituras, antes);
  });
});

// ======================================================================
describe("MT-03 · Rama pendiente de cobertura", () => {
  it("MT-03.1 un canal que lanza un valor que no es Error (un texto) también deja su motivo", async () => {
    const lanzaTexto = new CanalEspia("push");
    lanzaTexto.enviar = async () => { throw "503 Service Unavailable"; };
    const { p } = crear([lanzaTexto]);
    const r = await p.programarAviso(10, 1, "Tarea", fechaLimite);
    assert.equal((await p.enviarAviso(r, ana)).detalle, "push: 503 Service Unavailable");
  });
});
