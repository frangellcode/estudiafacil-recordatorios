-- Tablas mínimas de EstudiaFácil que usa el Programador de Recordatorios, antes de la migración 001.
-- Solo para la base de datos temporal del monitoreo.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

CREATE TABLE usuarios (
  id_usuario        serial PRIMARY KEY,
  nombre            text NOT NULL,
  correo            text,
  token_dispositivo text
);

CREATE TABLE recordatorios (
  id_recordatorio serial PRIMARY KEY,
  id_tarea        integer     NOT NULL,
  id_usuario      integer     NOT NULL REFERENCES usuarios (id_usuario),
  titulo_tarea    text        NOT NULL,
  horas_antes     integer     NOT NULL,
  fecha_aviso     timestamptz NOT NULL,
  mensaje         text        NOT NULL,
  enviado         boolean     NOT NULL DEFAULT false,
  cancelado       boolean     NOT NULL DEFAULT false,
  canal_usado     text,
  intentos        integer     NOT NULL DEFAULT 0
);

CREATE TABLE avisos_locales (
  id_aviso   bigserial PRIMARY KEY,
  id_usuario integer     NOT NULL REFERENCES usuarios (id_usuario),
  mensaje    text        NOT NULL,
  fecha      timestamptz NOT NULL
);
