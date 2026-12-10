## Qué cambia

<!-- Una o dos líneas. Enlazar la acción del plan (A1–A5) o la no conformidad (NC-xx). -->

**Tipo de rama:** evolutivo / correctivo / perfectivo / adaptativo / proceso / version
**Acción o defecto:**
**Versión objetivo:**

## Cómo se verificó

- [ ] `npm run ci:pruebas` (pruebas + cobertura 100 %)
- [ ] `npm run ci:complejidad` (CC ≤ 5)
- [ ] `npm run ci:mutantes` (mutación ≥ 90 %), con mutantes nuevos para el comportamiento nuevo
- [ ] `npm run tipos`

## Lista de revisión

- [ ] Los commits siguen `tipo(alcance): descripción` y cada uno deja el proyecto compilando
- [ ] El comportamiento nuevo tiene pruebas que fallarían sin el cambio
- [ ] No se rompió el contrato de las interfaces (`RepositorioRecordatorios`, `CanalNotificacion`) o se documentó
- [ ] CHANGELOG.md actualizado en la sección *Sin publicar*
