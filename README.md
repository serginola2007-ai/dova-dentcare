# DOVA — Sistema de gestión odontológica
### Producto independiente, para varias clínicas

DOVA es **una sola aplicación, una sola lógica, un solo backend y una sola
base de datos**. Tiene un único diseño, **Mecánico** (escritorio clásico),
con la paleta propia de DOVA "grafito y verde" en modo claro u oscuro.
Cada clínica es un cliente que se da de alta desde Plataforma.

## Estructura

```
dova/
├── netlify.toml        Config de deploy del frontend en Netlify
├── backend/             API REST (Node.js + Express + PostgreSQL) — ÚNICA, la usan los 3 diseños
└── frontend/
    ├── app/              Todo el código del front: core/ (motor), components/, pages/, styles/ — ver frontend/README.md
    │   ├── app.js         Boot de la SPA + selector/redirección de diseño
    │   ├── api.js         Cliente HTTP (sesión, tokens, endpoints)
    │   ├── app/pages/vistas.js       Todas las pantallas (HTML + listeners)
    │   ├── app/styles/base.css       Variables de marca y estilos base compartidos
    │   ├── config.js      URL del backend para desarrollo local (ver Netlify más abajo)
    │   └── config.template.js  Plantilla que Netlify usa para generar config.js en el build
    ├── mecanico/         index.html de entrada (el único diseño, claro y oscuro)
    └── mecanico/         Diseño 4: sistema de escritorio clásico con los colores de la clínica, íconos y parámetros activos
```

El diseño comparte el 100% de la lógica (`app/`) y solo cambian
`index.html` (fuentes/estructura mínima) y `app/styles/tema-mecanico.css` (colores/layout). Esto
significa que corregir un bug o agregar una función se hace **una sola vez**
y se refleja automáticamente en los tres.

## Instalación

```bash
git clone <este repositorio>
cd DOVA/backend && npm install
```

El frontend no tiene dependencias ni build — es HTML/CSS/JS plano servido
directamente.

## Desarrollo

### Backend
```bash
cd backend
cp .env.example .env      # completar DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET
npm run migrate:up        # crea/actualiza todas las tablas, incluida la preferencia de diseño
npm run seed               # clínica inicial (DOVA), roles, permisos y usuario admin/admin
npm run dev                 # http://localhost:4000 (con recarga automática)
```

### Frontend
Servir la carpeta `frontend/` con cualquier servidor de archivos estáticos
(no requiere build para desarrollo local):
```bash
cd frontend
npx serve -l 8080 .
```
Luego abrir `http://localhost:8080/mecanico/index.html` (o `minimalista`/`tecnico` —
cualquiera de los tres sirve como punto de entrada; ver "Sistema de
diseños" más abajo para cómo decide DOVA cuál mostrar).

En Windows, `Iniciar DOVA.bat` hace exactamente esto (levanta backend y
frontend y abre el navegador) y `Detener DOVA.bat` los cierra.

**Importante**: `backend/.env` debe tener `CORS_ORIGIN` apuntando al origen
donde se sirve el frontend (por defecto `http://localhost:8080`).

Usuario de acceso inicial: **admin / admin** (usuario protegido, no se puede
desactivar ni eliminar — garantiza que la clínica nunca quede sin administración).
En el primer ingreso DOVA obliga a cambiar esa contraseña. Si se define la
variable `ADMIN_PASSWORD` antes del primer seed, el admin se crea con esa clave.

## Variables de entorno

### Backend (`backend/.env`, ver `backend/.env.example`)

| Variable | Qué es |
|---|---|
| `NODE_ENV` | `development` / `production` |
| `PORT` | Puerto del servidor API (default 4000) |
| `DATABASE_URL` | Cadena de conexión Postgres (`postgres://usuario:password@host:5432/basededatos`) |
| `JWT_SECRET` | Secreto para firmar los access tokens (15 min) |
| `JWT_REFRESH_SECRET` | Secreto para los refresh tokens (7 días) — **no reutilizar el de arriba** |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_PLANTILLA`, `WHATSAPP_IDIOMA`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Opcionales: recordatorios automáticos por WhatsApp Business (ver `docs/WHATSAPP.md`). Sin ellas, se mandan desde el WhatsApp de la recepción. |
| `CRON_SECRET` | Opcional: clave del disparo programado de recordatorios (`/api/recordatorios/cron`), 32+ caracteres. |
| `PUBLIC_URL` | Opcional: dirección pública para los enlaces de los mensajes (en Render se toma sola de `RENDER_EXTERNAL_URL`). |
| `JWT_EXPIRES_IN` | Duración del access token (default `15m`) |
| `JWT_REFRESH_EXPIRES_IN` | Duración del refresh token (default `7d`) |
| `CORS_ORIGIN` | Uno o varios orígenes separados por coma (sin barra final) desde los que se acepta el frontend, ej. `https://tu-sitio.netlify.app`, o `*` para permitir cualquiera (solo en desarrollo) |
| `PGSSLMODE` | Poner en `require` cuando el Postgres es remoto (Render y la mayoría de los administrados lo exigen). Se detecta solo si `DATABASE_URL` no apunta a `localhost` y `NODE_ENV=production`, así que en general no hace falta setearla a mano — `render.yaml` ya la incluye |

Ninguna de estas variables tiene un valor real en el repositorio — `.env` no
se versiona (agregalo a tu `.gitignore` si no está).

### Frontend (Netlify)

El frontend no usa un bundler (no es Vite/webpack), así que la URL del
backend NO se hardcodea en el HTML: se inyecta en el build de Netlify.

| Variable (en Netlify > Site settings > Environment variables) | Qué es |
|---|---|
| `DOVA_API_URL` | URL pública del backend desplegado, ej. `https://dova-api.onrender.com/api` |

El build de Netlify (definido en `netlify.toml`) genera
`frontend/app/core/config.js` a partir de `frontend/app/core/config.template.js`,
reemplazando el placeholder por el valor de `DOVA_API_URL`. Si la variable no
está seteada, cae al `localhost:4000` de desarrollo (útil para un build de
prueba, pero hay que configurarla para producción real).

Para desarrollo local no hace falta tocar nada: `frontend/app/core/config.js`
ya viene versionado con `http://localhost:4000/api` para que `Iniciar DOVA.bat`
funcione de una.

- `WEB_EN_INICIO` (opcional, `true`/`false`): si es `true`, la dirección principal (`/`) abre la página web de la clínica. Si no, abre la página de DOVA como producto (`/dova/`: funciones, planes y contacto). El sistema del personal está siempre en `/mecanico/`.
- `DOVA_CLINICA_POR_DEFECTO` (opcional): código de la clínica a la que entra el login cuando no se indica otra (por defecto `dova`). `DOVA_CLINICA_NOMBRE` (opcional): nombre de la clínica inicial que crea el seed en una instalación nueva (por defecto `DOVA`).
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (opcionales): activan los avisos push en celulares y compus (la app instalada avisa de turnos, cobros y mensajes aunque esté cerrada). Generalas una sola vez con `npx web-push generate-vapid-keys` y no las cambies después (cada cambio desactiva los dispositivos ya suscritos). `VAPID_SUBJECT` es un `mailto:` de contacto. Sin las claves, la tarjeta "Avisos en este dispositivo" no aparece.
- `PAGOPAR_PUBLIC_KEY`, `PAGOPAR_PRIVATE_KEY` (opcionales): conectan el cobro online (Pagopar). En Pagopar, la URL de respuesta es `<PUBLIC_URL>/api/cobro-online/aviso/pagopar`. Sin estas claves, el cobro online no se ofrece.
- Cada clínica puede tener su propio WhatsApp Business y Pagopar (Plataforma → ficha → Editar configuración → Integraciones); si no, usa los de arriba. Los secretos se guardan cifrados con `DOVA_CLAVE_SECRETOS` (opcional, 32 bytes en hex o base64; si falta se deriva de `JWT_SECRET`: cambiar cualquiera de las dos obliga a volver a cargar los tokens de las clínicas).
- `WEB_CLINICA_ID` (opcional): clínica que atiende la dirección vieja `/web/`. Cada clínica tiene la suya en `/c/<código>/`.
- **Tiempo real**: no necesita configuración. DOVA escucha la base (LISTEN/NOTIFY) y avisa a las pantallas abiertas por `GET /api/eventos` (Server-Sent Events). Ver CORRECCIONES.md → Tiempo real.
- **Cuentas de pacientes en la web**: no necesitan email. Las personas nuevas se registran solas; los pacientes con ficha entran con un código que se genera en DOVA → Página web → "Cuentas de pacientes" y se manda por WhatsApp.
- **Email (opcional, solo avisos de pagos)**: el plan gratis de Render bloquea el SMTP, así que se usa **Brevo** por su API web: `BREVO_API_KEY` y `MAIL_REMITENTE` (email verificado en Brevo), `MAIL_NOMBRE` opcional. Con un plan pago también sirve SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE`). Para pruebas locales: `MAIL_TRANSPORTE=archivo` y `MAIL_ARCHIVO=/ruta/emails.jsonl`.

## Diseño único y modo claro / oscuro

DOVA tiene **un solo diseño** (el mecánico: menú en mayúsculas, íconos a la izquierda, ventanas, parámetros activos y colores de la clínica). Lo único que cada usuario elige es el **modo claro u oscuro**, y solo se cambia en **Configuración → Apariencia** (no hay botones de modo en otro lado ni en el ingreso).

- Se guarda en el usuario (`usuarios.tema_preferido`: `claro` por defecto u `oscuro`), así lo acompaña en cualquier dispositivo. `PATCH /api/usuarios/me/preferencias` con `{ "tema": "claro" | "oscuro" }`.
- El navegador guarda además `dova-tema` para pintar bien la pantalla de ingreso; `app/core/pre-carga.js` lo aplica antes de pintar (sin parpadeo). Sin elección guardada, claro (no se usa la preferencia del sistema operativo).
- Los dos modos están en `frontend/app/styles/tema-mecanico.css` (variables `--mec-*`). Las ventanas abiertas reciben el cambio al instante.
- Las direcciones viejas (`/moderno/`, `/minimalista/`, `/tecnico/`) redirigen a `/mecanico/`. La carpeta se llama `mecanico` por historia.

## Deployment

### Todo en Render (recomendado): un solo servicio, una sola dirección

El servidor de DOVA sirve **la API y las pantallas** (los 3 diseños) desde
la misma dirección, así que no hace falta Netlify ni configurar CORS.

Hay dos blueprints:
- `render.yaml` (el que Render toma por defecto): **gratis, para probar**. La
  base se borra a los 30 días, el servidor se apaga tras 15 min sin uso y
  los archivos subidos se pierden al actualizar.
- `render-pago.yaml` (**uso real**; en Render → Blueprint Path poner
  `render-pago.yaml`) crea:

| Recurso | Plan | Para qué |
|---|---|---|
| Servicio web `dova` | `0.5c-512mb` (Starter, ~US$ 7/mes) | API + pantallas, siempre encendido |
| Postgres `dova-db` | `0.1c-256mb` (Basic, ~US$ 6/mes + 5 GB) | Base de datos (sin acceso desde internet) |
| Disco `dova-archivos` (1 GB) | ~US$ 0,25/mes | Fotos, estudios y adjuntos (no se pierden al actualizar) |

Región: Virginia (la más cercana a Paraguay). El plan gratis de Render
**no sirve** para uso real: la base gratis se borra a los 30 días y no
permite disco para archivos.

**Pasos:**
1. Subí la carpeta `DOVA` completa a un repositorio **privado** de GitHub.
2. En [render.com](https://render.com) conectá tu GitHub y cargá una
   tarjeta (los planes son pagos).
3. **New → Blueprint** → elegí el repositorio (para uso real, en
   *Blueprint Path* poné `render-pago.yaml`) → **Apply**. No hay que
   completar ninguna variable: las claves secretas se generan solas.
4. Render instala, prepara la base (`migrate:up` + `seed`) y arranca. Tarda unos minutos la primera vez.
5. Abrí la dirección que te da Render (ej. `https://dova.onrender.com`),
   entrá con **admin / admin** y elegí la contraseña nueva que DOVA pide.

**Actualizaciones:** cada vez que subís cambios a GitHub, Render vuelve a
desplegar solo. Las migraciones aplican únicamente lo nuevo (nunca borran
datos) y el seed no duplica nada.

**Dominio propio** (ej. `sistema.tuclinica.com`): Render → servicio
`dova` → Settings → Custom Domains.

**Opcional:** `ADMIN_PASSWORD` (contraseña inicial del admin, solo antes del
primer deploy) y `CORS_ORIGIN` (solo si además publicás las pantallas en
otro dominio, ej. Netlify).

### Alternativa: pantallas en Netlify y API en Render

También se puede publicar `frontend/` en Netlify (lee `netlify.toml`) con
la variable `DOVA_API_URL` = `https://<tu-servicio>.onrender.com/api`, y
en Render agregar `CORS_ORIGIN` = la dirección de Netlify. No es
necesario si se usa Render solo.

### Base de datos

Cualquier Postgres administrado sirve (Render Postgres, Railway, Neon,
Supabase, RDS, un Postgres propio en el mismo VPS). Solo hace falta que
`DATABASE_URL` sea alcanzable desde donde corra el backend. Las migraciones
(`db/migrations/0001` a `0022`) son acumulativas y nunca destructivas — se
pueden correr contra una base ya existente sin perder datos.

## Seguimiento integral (migración 0020)

DOVA incorpora el seguimiento clínico a largo plazo: salud estructurada con alertas e interacciones, recalls automáticos, periodontograma de 6 sitios, implantes, endodoncia, ortodoncia, prevención, esterilización trazable, laboratorio, seguros, cuenta corriente, comisiones, indicadores y auditoría. El detalle completo, con cada función, los permisos nuevos y cómo se probó, está en [`SEGUIMIENTO-INTEGRAL.md`](SEGUIMIENTO-INTEGRAL.md).

Las correcciones hechas después de la simulación de un año de uso están en [`CORRECCIONES.md`](CORRECCIONES.md).

## Qué se implementó en esta sesión — Selector de diseño (moderno/minimalista/técnico)

- **Backend**: nueva migración `0019_diseno_preferido.js` (columna
  `diseno_preferido` en `usuarios`, con `CHECK` a nivel de base de datos
  además de la validación en el backend). Endpoint nuevo
  `PATCH /api/usuarios/me/preferencias` (self-service, cualquier usuario
  logueado, valida el valor recibido). `disenoPreferido` viaja ahora en la
  respuesta de `POST /api/auth/login`.
- **Frontend**: pantalla de selección de primer login, sección
  Configuración → Apariencia para cambiarlo después, redirección automática
  entre carpetas de tema preservando la sesión, y el script anti-parpadeo
  en cada `index.html`.
- **Deploy**: `netlify.toml` nuevo (publica los 3 diseños desde un solo
  sitio), `app/core/config.template.js` + `app/core/config.js` para no
  hardcodear la URL del backend.
- **Ningún módulo, permiso, rol ni dato existente se tocó** — ver la
  sección de pruebas realizadas más abajo.

## Qué queda para una siguiente sesión
- Vistas de frontend para: odontograma visual, consentimientos con firma en canvas, recetas, laboratorio, lista de espera, gestión de usuarios/roles desde la UI (el backend ya soporta todo esto).
- Facturación electrónica de Paraguay (SIFEN/SET): DOVA ya tiene el módulo **Facturación** de comprobantes internos (ver CORRECCIONES.md → Facturación). Falta solo conectar un proveedor de timbrado/factura electrónica cuando se decida.
- Inconsistencia preexistente (no introducida en esta sesión, mencionada
  para que quede documentada): el toggle de modo claro/oscuro
  (`#theme-toggle-btn`) solo está conectado en `moderno/index.html`, no en
  `minimalista/tecnico`. Es un eje totalmente independiente del selector de
  diseño (moderno/minimalista/técnico) y no formaba parte de este pedido.
