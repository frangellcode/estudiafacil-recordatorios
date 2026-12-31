// Repositorios del componente sobre PostgreSQL. Los usan la aplicación y el monitor.

import type { BaseDatos } from "./baseDatos.ts";
import type { RepositorioRecordatorios, RepositorioUsuarios } from "../../src/ProgramadorRecordatorios.ts";
import type { Recordatorio, Usuario } from "../../src/modelos.ts";

const aRecordatorio = (f: Record<string, any>): Recordatorio => ({
  idRecordatorio: f.id_recordatorio, idTarea: f.id_tarea, idUsuario: f.id_usuario,
  tituloTarea: f.titulo_tarea, horasAntes: f.horas_antes, fechaAviso: f.fecha_aviso, mensaje: f.mensaje,
  enviado: f.enviado, cancelado: f.cancelado, canalUsado: f.canal_usado ?? undefined,
  intentos: f.intentos, reservadoHasta: f.reservado_hasta ?? undefined,
});

export class RecordatoriosPostgres implements RepositorioRecordatorios {
  private readonly bd: BaseDatos;
  constructor(bd: BaseDatos) { this.bd = bd; }

  async nuevoId() {
    const { rows } = await this.bd.query("SELECT nextval('recordatorios_id_recordatorio_seq')::int AS id");
    return rows[0].id as number;
  }
  async guardar(r: Recordatorio) {
    await this.bd.query(
      `INSERT INTO recordatorios (id_recordatorio, id_tarea, id_usuario, titulo_tarea, horas_antes, fecha_aviso,
                                  mensaje, enviado, cancelado, canal_usado, intentos, reservado_hasta)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id_recordatorio) DO UPDATE SET horas_antes = $5, fecha_aviso = $6, mensaje = $7, enviado = $8,
         cancelado = $9, canal_usado = $10, intentos = $11, reservado_hasta = $12`,
      [r.idRecordatorio, r.idTarea, r.idUsuario, r.tituloTarea, r.horasAntes, r.fechaAviso, r.mensaje,
        r.enviado, r.cancelado, r.canalUsado ?? null, r.intentos ?? 0, r.reservadoHasta ?? null]);
  }
  async buscar(id: number) {
    const { rows } = await this.bd.query("SELECT * FROM recordatorios WHERE id_recordatorio = $1", [id]);
    return rows[0] && aRecordatorio(rows[0]);
  }
  async reservarPendientes(ahora: Date, limite: number, reservaHasta: Date) {
    const { rows } = await this.bd.query(
      `UPDATE recordatorios SET reservado_hasta = $3
       WHERE id_recordatorio IN (
         SELECT id_recordatorio FROM recordatorios
         WHERE NOT enviado AND NOT cancelado AND intentos < 5 AND fecha_aviso <= $1
           AND (reservado_hasta IS NULL OR reservado_hasta <= $1)
         ORDER BY fecha_aviso LIMIT $2
         FOR UPDATE SKIP LOCKED)
       RETURNING *`, [ahora, limite, reservaHasta]);
    return rows.map(aRecordatorio);
  }
  /** NC-11: si el registro existe pero quedó abandonado, lo retoma; dos procesos no pueden retomarlo a la vez. */
  async registrarEnvio(r: Recordatorio, ahora: Date, abandonadoDesde: Date) {
    const { rows } = await this.bd.query(
      `INSERT INTO envios (id_recordatorio, fecha_aviso, registrado_en) VALUES ($1, $2, $3)
       ON CONFLICT (id_recordatorio, fecha_aviso) DO UPDATE SET registrado_en = $3 WHERE envios.registrado_en <= $4
       RETURNING id_envio`, [r.idRecordatorio, r.fechaAviso, ahora, abandonadoDesde]);
    return rows.length === 1;
  }
  async anularEnvio(r: Recordatorio) {
    await this.bd.query("DELETE FROM envios WHERE id_recordatorio = $1 AND fecha_aviso = $2", [r.idRecordatorio, r.fechaAviso]);
  }
}

export class UsuariosPostgres implements RepositorioUsuarios {
  private readonly bd: BaseDatos;
  constructor(bd: BaseDatos) { this.bd = bd; }
  async buscar(id: number): Promise<Usuario | undefined> {
    const { rows } = await this.bd.query("SELECT * FROM usuarios WHERE id_usuario = $1 AND eliminado_en IS NULL", [id]);
    const f = rows[0];
    return f && { idUsuario: f.id_usuario, nombre: f.nombre, correo: f.correo ?? undefined, tokenDispositivo: f.token_dispositivo ?? undefined };
  }
}
