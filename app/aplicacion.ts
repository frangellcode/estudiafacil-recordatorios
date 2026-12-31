// Ensambla la aplicación: base de datos, componente, servicios simulados, cron y consultas de la pantalla.

import { crearProgramadorRecordatorios } from "../src/configuracion.ts";
import { Cron } from "./Cron.ts";
import { conectar } from "./datos/baseDatos.ts";
import type { BaseDatos, OpcionesBD } from "./datos/baseDatos.ts";
import { RecordatoriosPostgres, UsuariosPostgres } from "./datos/repositorios.ts";
import { GestorTareas } from "./GestorTareas.ts";
import { Reloj } from "./Reloj.ts";
import { CANALES, ServiciosSimulados } from "./ServiciosSimulados.ts";

export const PICO_MAX = 5_000;
export type Aplicacion = Awaited<ReturnType<typeof crearAplicacion>>;

export async function crearAplicacion(opciones: OpcionesBD) {
  const bd = await conectar(opciones);
  await sembrar(bd);
  const reloj = new Reloj(bd);
  await reloj.cargar();
  const servicios = new ServiciosSimulados(bd, reloj);
  const programador = crearProgramadorRecordatorios({
    fcm: servicios.fcm, bandeja: servicios.bandeja, correo: servicios.correo,
    recordatorios: new RecordatoriosPostgres(bd), usuarios: new UsuariosPostgres(bd),
  }, { reloj: () => reloj.ahora() });
  const cron = new Cron(programador, reloj);
  const tareas = new GestorTareas(bd, programador, reloj);

  return {
    bd, reloj, servicios, cron, tareas,
    /** Crea N avisos que vencen ahora mismo, para ver el comportamiento de la semana VIII. */
    async crearPico(avisos: number): Promise<void> {
      if (!Number.isInteger(avisos) || avisos < 1 || avisos > PICO_MAX) throw new Error(`El pico debe tener entre 1 y ${PICO_MAX} avisos`);
      await bd.query(
        `INSERT INTO recordatorios (id_tarea, id_usuario, titulo_tarea, horas_antes, fecha_aviso, mensaje)
         SELECT 0, u.id, 'Pico ' || i, 24, $2::timestamptz, 'Prueba de carga ' || i || ' vence en 24 horas'
         FROM generate_series(1, $1::int) i, (SELECT min(id_usuario) AS id FROM usuarios WHERE eliminado_en IS NULL) u
         WHERE u.id IS NOT NULL`, [avisos, new Date(reloj.ahora())]);
    },
    async estado() {
      const ahora = new Date(reloj.ahora());
      return {
        ahora: ahora.toISOString(), motor: bd.motor, ocupado: cron.ocupado, ciclos: cron.ciclos,
        servicios: CANALES.map((canal) => ({ canal, caido: servicios.caidos.has(canal) })),
        ...(await consultarEstado(bd, ahora)),
      };
    },
    async cerrar(): Promise<void> {
      await cron.detener();
      await bd.cerrar();
    },
  };
}

/** Dos estudiantes de ejemplo: Ana recibe push; Luis no dio permiso y usa el plan B. */
async function sembrar(bd: BaseDatos): Promise<void> {
  await bd.query(`INSERT INTO usuarios (nombre, correo, token_dispositivo)
    SELECT * FROM (VALUES ('Ana', 'ana@ejemplo.test', 'telefono-de-ana'), ('Luis', 'luis@ejemplo.test', NULL)) v
    WHERE NOT EXISTS (SELECT 1 FROM usuarios)`);
}

async function consultarEstado(bd: BaseDatos, ahora: Date) {
  const filas = async (sql: string, valores: unknown[] = []) => (await bd.query(sql, valores)).rows;
  return {
    usuarios: await filas(`SELECT id_usuario AS id, nombre, token_dispositivo IS NOT NULL AS "tienePush"
      FROM usuarios WHERE eliminado_en IS NULL ORDER BY id_usuario`),
    tareas: await filas(`SELECT t.id_tarea AS id, t.titulo, t.materia, u.nombre AS estudiante, t.fecha_limite AS "fechaLimite",
        t.completada, r.fecha_aviso AS "fechaAviso", r.horas_antes AS "horasAntes", r.enviado, r.cancelado, r.canal_usado AS canal, r.intentos
      FROM tareas t JOIN recordatorios r USING (id_recordatorio) JOIN usuarios u ON u.id_usuario = t.id_usuario
      ORDER BY t.completada, t.fecha_limite, t.id_tarea`),
    buzon: await filas(`SELECT id_mensaje::int AS id, canal, destinatario, mensaje, recibido_en AS fecha
      FROM buzon_simulado ORDER BY id_mensaje DESC LIMIT 12`),
    indicadores: (await filas(`SELECT count(*) FILTER (WHERE enviado)::int AS enviados,
        count(*) FILTER (WHERE NOT enviado AND NOT cancelado AND fecha_aviso <= $1)::int AS vencidos,
        count(*) FILTER (WHERE NOT enviado AND NOT cancelado AND fecha_aviso > $1)::int AS programados,
        count(*) FILTER (WHERE cancelado)::int AS cancelados,
        (SELECT count(*)::int FROM buzon_simulado) AS entregas FROM recordatorios`, [ahora]))[0],
  };
}
