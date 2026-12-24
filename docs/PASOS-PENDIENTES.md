# Pasos que necesitan tus cuentas (Sergio)

Lo que se pudo hacer desde el código ya está hecho. Esto necesita tus accesos, tu tarjeta o una firma. En orden de urgencia.

## 1. Copias de seguridad — HOY (5 minutos)

Hoy **no se está haciendo ninguna copia**: faltan dos secretos en GitHub. Desde esta versión, la corrida diaria sale en rojo y GitHub te manda un correo hasta que se configure.

1. Render → `dova-db` → **Connect** → copiar la **External Database URL**.
2. GitHub → `dova-dentcare` → **Settings → Secrets and variables → Actions → New repository secret**:
   - `DOVA_BACKUP_DATABASE_URL` = la URL del paso 1.
   - `DOVA_BACKUP_CLAVE` = una frase de 20 caracteres o más.
3. Guardar la frase también fuera de GitHub (sin ella las copias no se abren).
4. Actions → «Copia de seguridad» → **Run workflow** → tiene que terminar en verde.

Detalle y restauración: `docs/COPIAS.md` (la restauración se probó acá y funciona).

## 2. Plan pago de Render — antes del 25/12

La base gratis vence a los 30 días de creada (≈ 25/12/2026); después hay 14 días de gracia y se borra.

- Render → `dova-db` → **Change instance type** → **Basic-256mb** (US$ 6/mes). Se cambia sin perder datos.
- Render → servicio `dova` → **Settings → Instance type** → **Starter** (US$ 7/mes): deja de dormirse y arranca al instante en las demos.
- Total aproximado: **US$ 13/mes** más almacenamiento (US$ 0,30 por GB).
- Con la base paga, Render además guarda sus propias copias.

## 3. Entrar como proveedor y armar la clínica de demostración (10 minutos)

Después de este deploy, el usuario `admin` de la clínica `dova` queda como **proveedor** (antes, con la base nueva, no tenía acceso a Plataforma).

1. Entrar a https://dova.onrender.com/mecanico/ con `admin` y la clave que mostró el registro del deploy (Render → `dova` → Events → el deploy → Logs → buscar `seed`). Te pide cambiarla.
2. **Administración → Plataforma → + Nueva clínica**: nombre «Clínica Demo», código `demo`, plan Premium, mensualidad 0.
3. En la fila de «Clínica Demo» → **Cargar datos de ejemplo** → anotar las claves de `recepcion` y `odontologa`.
4. Para la demo: https://dova.onrender.com/mecanico/?clinica=demo

## 4. Monitor de caídas (5 minutos)

UptimeRobot gratis, vigilando `https://dova.onrender.com/api/health/completo` cada 5 minutos. Pasos: `docs/MONITOREO.md`.

## 5. Revisión legal antes de firmar con la primera clínica

Quedaron publicados los **Términos** (`/dova/terminos.html`), la **Política de privacidad** (`/dova/privacidad.html`), el **aviso de privacidad para pacientes** en la web de cada clínica y el **modelo de contrato** con el acuerdo de datos (`docs/legal/contrato-servicio.md`). Están escritos según la Ley 7593/2025 de datos personales, pero conviene que un abogado los revise una vez. Completar en el contrato tu C.I. y domicilio.

## 6. Repositorio privado

El repositorio `dova-dentcare` es **público**: cualquiera puede ver el código. Antes de cambiarlo, confirmar que Render tiene acceso a repositorios privados (Render → Account Settings → GitHub → permisos de la app). Después: GitHub → Settings → General → Danger Zone → **Change visibility → Private**. Hacer un deploy de prueba después.

## 7. Dominio propio (opcional, recomendado para vender)

Por ejemplo `dova.com.py` (NIC Paraguay) o `dovapy.com`. En Render → `dova` → **Settings → Custom Domains** se agrega y Render da el certificado. Después, actualizar `PUBLIC_URL` en las variables del servicio.

## 8. Cuando haya una clínica real

- **WhatsApp automático:** cuenta de WhatsApp Business en Meta y plantillas aprobadas (`docs/WHATSAPP.md`). Mientras tanto, los recordatorios salen con un toque desde el WhatsApp de recepción.
- **Cobro online (Pagopar):** cuenta de comercio y prueba en sandbox antes de ofrecerlo.
- **Facturación electrónica (SIFEN):** DOVA ya la tiene (ver `docs/SIFEN.md`), pero falta probarla con el ambiente de pruebas real de la DNIT con una clínica piloto (habilitación como facturador electrónico, timbrado electrónico, CSC y certificado digital). Hasta entonces, en la página decir «comprobantes».
