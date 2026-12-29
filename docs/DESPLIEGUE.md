# Despliegue y recuperación de DOVA

## Qué instalación usar

| | Archivo | Para qué |
|---|---|---|
| **Prueba** | `render.yaml` | Gratis. La base se BORRA a los 30 días, el servidor se duerme y los adjuntos de Ayuda técnica se pierden. **Nunca con pacientes reales.** |
| **Comercial** | `render-pago.yaml` | Base que no vence, servidor siempre encendido y disco para los adjuntos (unos US$ 14 por mes). |
| **Separada** | `netlify.toml` + backend en Render u otro | Solo si hace falta publicar las pantallas aparte. Render solo ya sirve todo. |

## Página de DOVA en Netlify y sistema en Render (recomendado)
La página que ven los clientes (funciones, planes, contacto) no necesita base ni servidor: publicada en Netlify abre siempre al instante, aunque Render esté dormido. El sistema, la web de cada clínica y la base siguen en Render.

1. `node scripts/pagina-netlify.js pagina-publica` arma la carpeta (con `DOVA_SISTEMA_URL` si el sistema cambia de dirección).
2. Netlify → proyecto `dova-py` → Deploys → arrastrar la carpeta.

## Pantallas en Netlify y backend en otro servidor
El navegador habla siempre con el dominio de Netlify, que reenvía `/api` y `/c` al backend. Es a propósito: la cookie de sesión es `HttpOnly` y `SameSite=Strict`, y un navegador no la manda a otro dominio. No hay que abrir CORS con credenciales ni guardar tokens en el navegador.

1. Netlify → Environment variables: `DOVA_API_URL` = `https://tu-backend.onrender.com/api`. Si falta, apunta a `localhost` o no es `https`, **el build falla** y sigue publicada la versión anterior.
2. Backend: `CORS_ORIGIN` = la dirección de Netlify, sin barra final (varias, separadas por coma). `COOKIES_SIEMPRE_SECURE=true`. `PUBLIC_URL` = la dirección de Netlify, para que los enlaces de los mensajes salgan con ella.
3. Los ingresos llegan desde las IP de Netlify: subir `LOGIN_LIMITE_IP_POR_MINUTO` (por ejemplo, 300). El límite por usuario no cambia.

Límite conocido: Netlify corta las conexiones largas. El tiempo real se reconecta solo, con unos segundos de demora. Con mucho uso conviene Render solo.

Se prueba sin publicar con `tests/ui-netlify.js`.

## Variables nuevas (25/12/2026)
Ninguna es obligatoria en la instalación actual de Render.

| Variable | Para qué |
|---|---|
| `PGSSL_CA` | Certificado de la autoridad (PEM) si la base remota usa una propia. |
| `PGSSL_SIN_VERIFICAR` | `true` acepta un certificado sin validar en una base **por internet**. Solo de paso. |
| `DOVA_VARIAS_INSTANCIAS` | `true` cuando hay más de un servidor: los límites de ingreso se cuentan en la base. |
| `DB_CONEXIONES` | Conexiones por servidor (10). Servidores × conexiones tiene que ser menor que el máximo de la base. |
| `DOVA_TOPE_REGLA` | Acciones que una automatización puede hacer en 24 horas antes de frenarse (300). |
| `WHATSAPP_REINTENTOS_MS` | Esperas entre reintentos (`1000,4000`). |

**SSL de la base.** Red interna del hosting: cifrada, sin validar (ese nombre no puede tener certificado público). Base por internet: cifrada y **validada**; si el certificado no se puede validar, DOVA no se conecta y el registro lo dice.

## Más de un servidor
- **Entre servidores:** guardar una sola vez, tareas automáticas (corre una a la vez), envíos, candados de agenda y de caja, y tiempo real. Todo vive en la base.
- **Sesiones y permisos:** cada servidor recuerda unos segundos. Un cierre de sesión o un cambio de permisos se avisa por la base y llega en milisegundos; **no es instantáneo**. Si un servidor pierde esa escucha, el tope es de 10 a 15 segundos.
- **Sigue en cada servidor:** los límites de búsqueda, exportación y pedidos en general, y la lista de últimos errores.
- **Archivos:** fotos, estudios y comprobantes se guardan en la base, así que valen para todos los servidores. Los adjuntos de Ayuda técnica van al disco (`UPLOADS_DIR`), y el disco de Render es de un solo servicio: con varios servidores, esos adjuntos se ven solo en el que los recibió.

## Actualizar
`git push` a `main` → Render prepara la base y publica. Las migraciones solo agregan. El servidor viejo termina lo que está guardando antes de cerrarse (hasta 25 segundos).

## Si algo sale mal
| Qué pasó | Qué hacer |
|---|---|
| La versión nueva falla | Render → `dova` → Events → la versión anterior → **Rollback**. Las migraciones agregan, así que la versión anterior sigue funcionando con la base nueva. |
| «DOVA no puede acceder a los datos» | Render → `dova-db`: ver si está suspendida o vencida. Al volver, DOVA se reconecta solo. |
| Se perdió o se dañó la base | 1) No borrar nada. 2) Crear una base nueva. 3) Restaurar la última copia: [COPIAS.md](COPIAS.md). 4) Apuntar `DATABASE_URL` a la nueva. 5) Controlar pacientes, turnos de hoy y caja. |
| Se perdió el servicio web | Recrearlo con el mismo blueprint. Copiar antes `DOVA_CLAVE_SECRETOS` y `JWT_SECRET`: sin ellas hay que volver a cargar las claves de WhatsApp, Pagopar y SIFEN de cada clínica. |
| Se perdió el disco | Fotos y estudios están en la base y entran en la copia diaria. Se pierden los adjuntos de Ayuda técnica, salvo que haya un respaldo del disco (Render → Disks → Snapshots). |

**Cuánto se puede perder:** con la copia diaria, hasta 24 horas. **Cuánto se tarda:** restaurar 2.800 pacientes y 30.000 turnos llevó segundos; el resto es crear la base y cambiar la variable (15 a 30 minutos).
