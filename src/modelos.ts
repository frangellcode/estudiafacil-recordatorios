// Entidades que usa el Programador de Recordatorios (salen del diagrama de clases).

export interface Usuario {
  idUsuario: number;
  nombre: string;
  correo?: string;
  tokenDispositivo?: string; // token de FCM; no existe si el usuario no dio permiso
}

export interface Recordatorio {
  idRecordatorio: number;
  idTarea: number;
  idUsuario: number;
  tituloTarea: string;   // NC-03: se guarda para poder rearmar el mensaje al reprogramar
  horasAntes: number;
  fechaAviso: Date;
  mensaje: string;
  enviado: boolean;
  cancelado: boolean;
  canalUsado?: string;
  intentos?: number;     // Semana VI (A5): ciclos del cron en que ningún canal pudo entregar
  reservadoHasta?: Date; // Semana VII (A1): un ciclo del cron lo tomó; nadie más lo toca hasta esa hora
}

export interface ResultadoEnvio {
  exito: boolean;
  canal: string;
  detalle?: string;
}
