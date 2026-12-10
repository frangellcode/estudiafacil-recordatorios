-- Semana VII · A1: reserva del lote y registro de envíos (PostgreSQL 16).
-- Cierra el riesgo de duplicados de la Unidad IV: dos ciclos del cron solapados
-- leían los mismos avisos pendientes y algunos salían dos veces.

BEGIN;

ALTER TABLE recordatorios
  ADD COLUMN reservado_hasta timestamptz;           -- ciclo que tomó el aviso; vence a los 5 min

CREATE INDEX idx_recordatorios_pendientes
  ON recordatorios (fecha_aviso)
  WHERE NOT enviado AND NOT cancelado;

-- Cada aviso (recordatorio + fecha de aviso) se registra una sola vez.
-- Reprogramar cambia fecha_aviso, así que el aviso nuevo tiene su propio registro.
CREATE TABLE envios (
  id_envio         bigserial PRIMARY KEY,
  id_recordatorio  integer     NOT NULL REFERENCES recordatorios (id_recordatorio) ON DELETE CASCADE,
  fecha_aviso      timestamptz NOT NULL,
  registrado_en    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_envios_aviso UNIQUE (id_recordatorio, fecha_aviso)
);

COMMIT;

-- RepositorioRecordatorios.reservarPendientes($1 = ahora, $2 = límite, $3 = reservado hasta)
--   UPDATE recordatorios SET reservado_hasta = $3
--   WHERE id_recordatorio IN (
--     SELECT id_recordatorio FROM recordatorios
--     WHERE NOT enviado AND NOT cancelado AND intentos < 5 AND fecha_aviso <= $1
--       AND (reservado_hasta IS NULL OR reservado_hasta <= $1)
--     ORDER BY fecha_aviso LIMIT $2
--     FOR UPDATE SKIP LOCKED)            -- otro ciclo salta las filas que este ya tomó
--   RETURNING *;
--
-- RepositorioRecordatorios.registrarEnvio(r)  → true si insertó una fila
--   INSERT INTO envios (id_recordatorio, fecha_aviso) VALUES ($1, $2) ON CONFLICT DO NOTHING;
--
-- RepositorioRecordatorios.anularEnvio(r)
--   DELETE FROM envios WHERE id_recordatorio = $1 AND fecha_aviso = $2;
