-- Trabajo final · v1.0.0: tablas de la aplicación web.

ALTER TABLE usuarios ADD COLUMN eliminado_en timestamptz; -- A7: el repositorio ya no lo encuentra

CREATE TABLE tareas (
  id_tarea        serial PRIMARY KEY,
  id_usuario      integer     NOT NULL REFERENCES usuarios (id_usuario),
  id_recordatorio integer     NOT NULL REFERENCES recordatorios (id_recordatorio),
  titulo          text        NOT NULL,
  materia         text        NOT NULL,
  fecha_limite    timestamptz NOT NULL,
  completada      boolean     NOT NULL DEFAULT false
);

-- Lo que habría recibido el estudiante. Solo lo escriben los servicios simulados.
CREATE TABLE buzon_simulado (
  id_mensaje   bigserial PRIMARY KEY,
  canal        text        NOT NULL,
  destinatario text        NOT NULL,
  mensaje      text        NOT NULL,
  recibido_en  timestamptz NOT NULL
);

-- Minutos que se adelantó el reloj de la demostración; se conserva al reiniciar.
CREATE TABLE reloj_demo (minutos integer NOT NULL);
INSERT INTO reloj_demo VALUES (0);
