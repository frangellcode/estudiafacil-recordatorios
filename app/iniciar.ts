// Punto de entrada: npm start. Variables opcionales: PUERTO, BD_URL y DATOS (carpeta de la base integrada).

import { crearAplicacion } from "./aplicacion.ts";
import { crearServidor } from "./servidor.ts";

const puerto = Number(process.env.PUERTO ?? 3000);
const app = await crearAplicacion({ url: process.env.BD_URL, carpeta: process.env.DATOS ?? "datos" });
const servidor = crearServidor(app);
servidor.listen(puerto, "127.0.0.1", () => console.log(`EstudiaFácil está lista en http://localhost:${puerto}  (Ctrl+C para detener)`));
app.cron.iniciar(60_000, (error) => console.error("El ciclo del cron falló:", error));

for (const senal of ["SIGINT", "SIGTERM"] as const) {
  process.once(senal, () => { servidor.close(); servidor.closeAllConnections(); void app.cerrar().then(() => process.exit(0)); });
}
