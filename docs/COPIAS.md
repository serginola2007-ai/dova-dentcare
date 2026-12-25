# Copias de seguridad de la base

## Qué hace
- Todos los días a las 04:17 (hora de Paraguay), GitHub hace una copia completa de la base de DOVA (`.github/workflows/copias.yml`).
- Antes de guardarla, verifica que se puede leer y que trae pacientes, turnos, usuarios y el historial de cambios.
- La copia se **cifra con AES-256** antes de salir del servidor de GitHub. Sin la clave, el archivo no sirve para nada.
- **Prueba cada copia:** la descifra y la restaura en una base vacía y descartable (nunca en la real), y compara tablas, pacientes y turnos con el original.
- Informa el resultado a DOVA: se ve en Plataforma → Estado del sistema. Si falla, si no se puede restaurar o si pasan más de 36 horas sin una buena, avisa en la campanita.
- Se guardan las copias de los **últimos 30 días** (se cambia con la variable `DOVA_BACKUP_DIAS` del repositorio, hasta 90) (GitHub → Actions → "Copia de seguridad" → cada ejecución → *Artifacts*).
- Cada copia tiene su huella SHA-256: al restaurar se comprueba que nadie la alteró.

## Activarlo (una sola vez, 5 minutos)
1. Render → `dova-db` → **Connect** → copiar la **External Database URL**.
2. GitHub → repositorio → **Settings → Secrets and variables → Actions → New repository secret**:
   - `DOVA_BACKUP_DATABASE_URL` = la URL del paso 1.
   - `DOVA_BACKUP_CLAVE` = una frase larga que solo sepan ustedes (20 caracteres o más; por ejemplo cuatro palabras sueltas y números).
   - `DOVA_CRON_SECRET` = el valor de `CRON_SECRET` en Render (Environment). Con ella DOVA recibe el resultado, y además salen los recordatorios programados.
3. **Guardar la clave también fuera de GitHub** (gestor de contraseñas o papel en un lugar seguro). Si se pierde, las copias no se pueden abrir.
4. Actions → "Copia de seguridad" → **Run workflow** para probarla. Tiene que terminar en verde y mostrar el archivo en *Artifacts*.

## Restaurar
1. Descargar el archivo de la copia (Actions → la ejecución del día → *Artifacts*) y descomprimir el `.zip`: quedan `dova-…dump.gpg` y su `.sha256`.
2. **Probar primero en una base vacía** (por ejemplo, una base nueva en Render o una local):
   ```bash
   scripts/restaurar-copia.sh dova-20261012-0717.dump.gpg "postgres://usuario:clave@host:5432/base_de_prueba"
   ```
   El script comprueba la huella, pide la clave, verifica la copia y pide escribir `si` antes de reemplazar los datos.
3. Si está todo bien, repetir contra la base real (o apuntar el servicio `dova` a la base restaurada en Render → Environment → `DATABASE_URL`).

4. Si además se rehace el servicio web en Render, copiar del anterior la variable `DOVA_CLAVE_SECRETOS` (o `JWT_SECRET`, si esa no estaba). Con ellas se cifran las claves propias de cada clínica (WhatsApp, Pagopar, certificado de SIFEN). Si se pierden, los datos quedan bien pero esas claves hay que cargarlas de nuevo; Plataforma → Estado del sistema dice cuáles.

**Con la instalación paga** la base no acepta conexiones de internet (`ipAllowList: []` en `render-pago.yaml`) y GitHub no puede copiarla. Opciones: usar solo los respaldos propios de Render, o abrir el acceso (Render → `dova-db` → Access Control) para sumar esta copia externa. La conexión va cifrada y con clave, pero la base queda visible desde afuera: es una decisión de seguridad.

La copia es de la base completa, con las fotos y los estudios de los pacientes. No incluye los adjuntos de Ayuda técnica, que van al disco.

Requisitos para restaurar: `gpg` y las herramientas de PostgreSQL 16 (`pg_restore`, `psql`).

## Importante
- El repositorio de GitHub hoy es **público**. Las copias van cifradas, pero conviene hacerlo **privado** (Settings → General → Danger Zone → Change visibility); el despliegue en Render sigue funcionando igual.
- La base del plan **gratis** de Render vence a los 30 días y no tiene copias propias. Para uso real: plan pago de la base (trae copias diarias de Render) **y** estas copias propias, que quedan fuera de Render.
- Prueba hecha acá: copia de la base de prueba (1196 pacientes, 4025 turnos, 45 consentimientos firmados) → cifrada → restaurada en una base vacía y sobre una con datos: mismos totales. Con la clave equivocada o el archivo alterado, no restaura.
- Segunda prueba (29/11/2026, con todas las migraciones hasta la 0064): copia de la clínica de demostración con el mismo procedimiento del workflow (pg_dump → verificación → gpg AES-256 → huella) → restaurada en una base vacía y otra vez sobre ella: 36 pacientes, 401 turnos, 223 pagos (Gs. 91.280.000) y 1382 registros de auditoría, iguales al original. `migrate:up` sobre la restaurada no tiene nada pendiente y DOVA arranca y deja entrar con esa base.

- Tercera prueba (25/12/2026, hasta la 0073): 130 tablas con la misma cantidad de filas y los 21 disparadores iguales (1.988 pacientes, 25.948 turnos).

## Estado al 29/11/2026
**Las copias NO se están haciendo**: faltan los dos secretos en GitHub (la corrida diaria terminaba en verde sin copiar nada; desde ahora termina en rojo para que llegue el aviso). Hay que hacer los pasos de «Activarlo» con la base nueva `dova-db`.
