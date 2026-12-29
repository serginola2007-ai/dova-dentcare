# DOVA — guía para Claude Code

DOVA es un sistema de gestión odontológica **propio e independiente** (Paraguay), para varias clínicas (cada una es un cliente en Plataforma). DentCareRC ya no es cliente: no volver a agregar su nombre, datos ni colores.
Incluye:
- pantallas del personal: agenda, pacientes, consulta, caja, facturación, inventario, reportes;
- la página web pública de la clínica;
- el portal del paciente.

Dueño: Sergio. Producción: https://dova.onrender.com (Render, despliegue automático desde `main` de `serginola2007-ai/dova-dentcare`).

## Cómo trabajar con Sergio

- Respuestas **breves, directas, en español rioplatense**.
- Entregables completos y listos para usar, no explicaciones a medias.
- Si algo es ambiguo y barato de rehacer, elegir la opción más recomendable y avisar en una línea. Preguntar solo si una decisión es cara o irreversible.
- Al terminar un cambio visible:
  - correr las pruebas que correspondan;
  - commitear y hacer push a `main` (despliega solo);
  - verificar que el deploy quedó en "success";
  - agregar una sección corta en `CORRECCIONES.md`.
- No pedirle que pruebe algo que se puede probar acá.

## Estructura

```
backend/            Node 22 + Express 5 + PostgreSQL (node-pg-migrate)
  src/app.js        arma el servidor en 5 pasos (seguridad → límites → API → pantallas → errores)
  src/rutas.js      MAPA DE LA API: [dirección, módulo, parte] — un módulo nuevo se suma acá
  src/arranque/     seguridad.js (CSP, CORS, JSON, registro), limites.js, frontend.js
  README.md         guía del backend (recorrido de un pedido, molde de módulo)
  src/config/       env.js, db.js, seguridad.js (sesiones, cookies, límites: todo por env)
  src/modules/*     un módulo por área: *.routes.js / *.service.js / *.repository.js
  src/utils/        auditoria, sesiones, cookies, montos, recurso (CRUD genérico con lista blanca y `soloPropio(req)` para limitar filas al usuario), tiempoReal (SSE)
  src/db/migrations 0001…0093 — SOLO se agregan nuevas, nunca se editan las viejas
  src/db/seed.js    roles, permisos, admin (nunca deja admin/admin en producción)
  scripts/          migrar.js, verificar-sintaxis.js, crear-usuario-app.sql
  tests/seguridad/  pruebas de seguridad (ver SECURITY-TESTS.md)
frontend/           JavaScript puro, sin build
  mecanico/         index.html: entrada de la app del personal (el ÚNICO diseño)
  app/core/         motor: api.js (DOVA), router.js (DovaApp: menú, permisos, navegar), ventanas.js, escritorio.js, tiempo-real.js, bloqueo.js, comandos.js, iconos.js, pwa.js
  app/components/   kit.js (DovaExt: formularios, tablas CRUD, pestañas, modales), visor, importar, mi-dia, accesos rápidos
  app/core/pantallas.js  registro de pantallas: cada archivo de app/pages se registra con DovaPantallas.registrar(ruta, { dibujar })
  app/components/ayudantes.js  DovaAyudantes (esc, fmtGs, fmtFecha, toast, abrirModal…): no duplicar ayudantes
  app/pages/        una pantalla por archivo (agenda, caja, inventario, finanzas, seguimiento, ficha-paciente, inicio…)
  README.md         guía del front (molde de pantalla y cómo agregar una)
  app/styles/       base.css, componentes.css, tema-mecanico.css (claro/oscuro), sobrio.css (último)
  README.md         guía corta del front: carpetas, reglas y cómo agregar una pantalla
  web/              página pública + portal del paciente
  dova/             página de DOVA como producto (funciones, planes con precio, contacto); `/` redirige acá salvo WEB_EN_INICIO=true
  sw.js             service worker (precache con VERSION)
```

## Comandos (desde `backend/`)

```bash
npm install
npm run migrate:up      # migraciones (usa MIGRATION_DATABASE_URL o DATABASE_URL)
npm run seed            # roles/permisos/admin (es seguro correrlo siempre)
npm run dev             # servidor con recarga (node --watch) → http://localhost:4000/mecanico/
npm run lint            # ESLint (tiene que dar 0)
npm run lint:front      # ESLint del front (frontend/eslint.config.js, tiene que dar 0)
npm run build           # node --check de todos los .js
npm audit               # tiene que dar 0 vulnerabilidades
```

Local: crear `backend/.env` a partir de `backend/.env.example` con un Postgres local. El usuario inicial en desarrollo es `admin` / `admin` y obliga a cambiar la contraseña.

## Reglas del proyecto (no romper)

**Seguridad.** El backend es la autoridad. Detalle en `SECURITY-AUDIT.md`.
- Cada ruta nueva lleva `requirePermiso(...)` y filtra por `req.clinicaId`. Todo ID que llega en el cuerpo se valida contra la clínica, igual que los de la URL.
- SQL siempre parametrizado. Nombres de columnas dinámicos solo desde listas fijas del código.
- Importes con `utils/montos.js`. Estados y totales los calcula el servidor.
- Sesión del personal:
  - el access token vive solo en memoria;
  - el refresh token va en la cookie HttpOnly `dova_rt` (Path `/api/auth`), cookie de navegador sin `Max-Age`;
  - la sesión vale solo en la pestaña donde se inició (`sessionStorage` `dova_pestana`): al abrir DOVA siempre se pide la contraseña;
  - el portal usa la cookie `dova_portal`;
  - los endpoints con cookie exigen la cabecera `X-DOVA-CSRF: 1`;
  - nunca guardar tokens en `localStorage`;
  - cada login es una fila de `sesiones`; el token de acceso lleva `sid` y el middleware corta al instante una sesión cerrada (401) o bloqueada (423);
  - **sin verificación en dos pasos** (decisión de la clínica; columnas `totp_*` sin uso);
  - usuario y contraseña se aceptan solo como texto plano (sin listas, objetos ni caracteres de control);
  - bloqueo de pantalla por inactividad (`app/core/bloqueo.js`, minutos en `clinicas.bloqueo_inactividad_min`);
  - SALIR pregunta "¿Estás seguro…?" (Cancelar / Cerrar) con `DovaTurnos.confirmar` (`app/core/router.js`); las pruebas que salen tocan `[data-si]`;
  - avisos de seguridad a los admins con `utils/alertas.js`.
- CSP `script-src 'self'`: **nada de scripts en línea** ni `onclick=` en el HTML. Todo JS va en archivos.
- Texto de usuario siempre escapado (`esc(...)`) antes de ponerlo en `innerHTML`.
- Base de datos: cambios solo con **migraciones nuevas**, no destructivas. La app puede correr con el usuario restringido `dova_app` (`APP_DATABASE_URL`), así que no hacer DDL en tiempo de ejecución.
- No commitear `backend/.env`, `node_modules` ni `uploads`. No imprimir secretos.

**Interfaz:**
- **Sin emojis.** Íconos solo con `DovaIcono('nombre')` (`app/core/iconos.js`, trazo lineal).
- Estilo Windows con identidad DOVA (`app/styles/tema-mecanico.css` + `app/styles/sobrio.css`, que se carga último):
  - letra del sistema (Segoe UI), textos en tipo oración (nada de mayúsculas sostenidas);
  - esquinas de 4px en controles y 8px en ventanas, menús y paneles que flotan; sombras solo en lo que flota;
  - indicadores en franja con divisiones, no una tarjeta por número;
  - tablas sin caja alrededor;
  - pestañas: con la sección ancha (≥820px, container query `contenido` sobre `.dova-main`) las de primer nivel (`X.subPestanas`, y las de la ficha `#ficha-tabs` desde 960px) pasan a un panel de navegación a la izquierda como la Configuración de Windows; angostas o anidadas quedan subrayadas arriba. El menú de Reportes usa el mismo aspecto;
  - cuadros (`abrirModal`) como diálogos de Windows: título de 20px y `.dova-modal-actions` como barra gris abajo con botones del mismo ancho (en computadora el cuadro nunca pasa el alto de su ventana y la barra queda fija abajo; probar los cuadros largos en 1280×640);
  - campos y listas desplegables de Windows (borde inferior verde al enfocar, flecha propia), controles segmentados (`.dova-cal-vistas`, `.odo-grupo`), avisos `toast()` como notificaciones (clases `.dova-toast`, sin estilos en línea) y barras de desplazamiento finas;
  - no anidar bordes.
- **Celular y tablet (23/12/2026, diseño aprobado en Canva):**
  - Celular (≤768px): estilo iOS con la identidad DOVA. Variables `--ios-*` (claro/oscuro) en `tema-mecanico.css`: fondo agrupado, tarjetas de 12px, título grande dentro de la sección (la barra de la ventana no lo repite), campos rellenos, segmentados, cuadros como hojas desde abajo, avisos arriba. Barra de pestañas `#mec-movil` (Inicio, Agenda, Pacientes, Caja, Más) con la activa marcada (`marcarIcono`); sin tira de ventanas. «Más» abre el menú como lista agrupada (`body.ios-menu`).
  - Pantallas: Inicio «Hoy» (franja, tarjeta del próximo turno con «Llegó»/«Llamar»), Pacientes con iniciales (`.dova-pac-tabla`), ficha con accesos rápidos (`.dova-ficha-rapidas`: Llamar, WhatsApp, Turno, Cuenta) y Agenda Día como lista con la semana arriba, la hora actual y huecos libres (`htmlDiaCelular` en `agenda.js`). Clases `.dova-solo-movil` / `.dova-no-movil`.
  - Tablet táctil (769–1366px, `body.ipad`): estilo iPad, menú fijo a la izquierda como lista, barra fina arriba y cada sección a pantalla completa a la derecha (`ventanas.js` la trata como celular).
- Un cambio visual común va en `app/`; lo del diseño va en `app/styles/tema-mecanico.css`, siempre con variables para que funcionen el modo claro y el oscuro.
- Pestañas de una sección: `X.subPestanas(...)` en `app/pages/*.js`. Si una sección del menú tiene pestañas, el menú de `app/core/router.js` las lista en `subs` con los **mismos id y permisos**.
- Un archivo nuevo del frontend se agrega en `mecanico/index.html`; la versión y el precache salen solos (ver «Archivos con versión»).
- Textos en español rioplatense, claros para personal no técnico ("Guardar", "No se pudo…", sin jerga).

## Pruebas

- **Seguridad:** `backend/tests/seguridad/` contra un servidor local en `NODE_ENV=production` con una base de prueba. Pasos y última corrida en `SECURITY-TESTS.md`.
- **Pantallas:** se prueban con Playwright en un navegador real (modo claro y oscuro, escritorio, tablet y celular), verificando que no haya desbordes ni errores de consola.
- **Barrido:** `tests/ui-barrido.js` abre todas las secciones con cada rol en notebook y celular; correrlo antes de publicar cambios de interfaz.
- La clínica 1 es la cuenta técnica (`es_plataforma`): una prueba que abra enlaces de pacientes de esa clínica usa `tests/ayuda-clinica.js`. Los envíos automáticos no salen después de las 21 h: de noche, correr servidor y prueba con otra `DOVA_TZ` (el resumen del día sale desde las 12 h).
- El límite de 10 logins por minuto por cuenta es real: al correr muchas pruebas seguidas, dejar ~1 minuto entre archivos.

## Recordatorios por WhatsApp

- Módulo `backend/src/modules/recordatorios/`.
- Proveedor en `utils/whatsapp.js`: API oficial de Meta, se activa con variables `WHATSAPP_*`.
- Webhook firmado: `/api/whatsapp/webhook`.
- Disparo externo: `POST /api/recordatorios/cron` con `X-DOVA-CRON`.
- Configuración paso a paso: `docs/WHATSAPP.md`.
- Número de cada odontólogo: `odontologos.whatsapp_numero/whatsapp_phone_id/whatsapp_envia`. Permiso `recordatorios.propios` = solo sus turnos.
- Pruebas con WhatsApp falso: `backend/tests/recordatorios.test.js`, `backend/tests/ui-recordatorios.js`.

## Avisos de cobro y reserva online
- Módulo `backend/src/modules/cobranza/`: avisos de cuotas y presupuestos (`cobranza_envios`, etapa única por la base), enlace privado `web/mi-pago.html#t=` (`cobranza_enlaces`, solo el hash). Corre junto con el cron de recordatorios.
- Reserva online: `calcularLibres` en `web.service.js` usa `odontologos.horarios` (o el horario de la clínica) y la cantidad de sillones activos.
- Pruebas: `tests/cobranza.test.js`, `tests/ui-cobranza.js`, `tests/reserva-horarios.test.js`.
- Mensajes automáticos (`backend/src/modules/mensajes/`): turno liberado (`ofertas_turno`, lo llama la cancelación en agenda/web/portal), controles con enlace `reservar.html#c=`, encuesta `encuesta.html#t=`. Envíos en `avisos_envios` (clave única), enlaces en `avisos_enlaces`. Pruebas: `tests/mensajes.test.js`, `tests/ui-mensajes.js`.
- Visor de radiografías: `app/components/visor.js` (`DovaVisor.abrir`). Presupuesto desde el odontograma: `presupuestoDesdeOdontograma` en `app/pages/ficha-operativa.js`.
- Manuales por rol (administrador, gerente, odontologo, recepcion, asistente, soporte): texto en `docs/manuales/contenido.js`, imágenes en `docs/manuales/img` (`capturas.js` + `imagenes.py`), PDF con `node docs/manuales/generar.js [rol]` → `frontend/docs/guias/manual-<rol>.pdf`. Se descargan en Configuración → Manuales (el propio primero). Si cambia un botón o una pantalla, actualizar el texto y regenerar. Prueba: `tests/ui-ayuda-usuarios.js` (también cubre el detalle de Ayuda técnica y «Nueva contraseña» en Usuarios).
- Mi día del odontólogo: `GET /api/pendientes/mi-dia` (`modules/pendientes/pendientes.midia.js`) + `app/components/mi-dia.js`. Pruebas: `tests/mi-dia.test.js`, `tests/ui-mi-dia.js`.

## Escritorio con ventanas
- `app/core/ventanas.js` (`DovaVentanas`): Inicio queda siempre de fondo y cada sección se abre en una ventana (un `<iframe>` con la misma app en `?ventana=1`). Estilo Windows: barra de título con ícono, minimizar / maximizar / cerrar, doble clic maximiza, arrastrar al borde de arriba maximiza y a los costados acopla a media pantalla (guía `.dova-ventana-guia`); zoom; en celular a pantalla completa. Se abren a la derecha de los accesos del escritorio. Se restauran al recargar (`sessionStorage dova-ventanas`, incluye `max`).
- Escritorio (`app/core/escritorio.js`, `body.win`, solo diseño mecánico): barra de tareas ABAJO (≥769px; en el celular va arriba) con botón «Menú» (logo de DOVA, `#dova-menu-toggle`), buscador, anclados (`ANCLADOS`, `.win-anclado[data-win-ir]`), ventanas abiertas (`#dova-tareas`), bandeja (campana, `[data-win-caja]`, reloj `[data-win-reloj]` con panel `#win-reloj-panel` de parámetros y próximo turno) y Salir (`#logout-btn`). El menú de funciones (`#menu-root`) vive dentro del menú Inicio (`#win-inicio`): grupos como títulos, funciones como mosaicos con ícono (`DovaIconoRuta`), buscador `#win-filtro` sin tildes, "Abiertas hace poco" (`#mec-recientes`) y pie con usuario/Configuración/Salir. Las pruebas abren el menú con `#dova-menu-toggle` antes de tocar `#menu-root`. Fondo: `iconos/fondo-escritorio(-oscuro).svg` (aros abiertos como la o del logo).
- En `app/core/router.js`: `ESCRITORIO` (página principal: `navegar()` abre ventanas) y `MODO_VENTANA` (adentro: renderiza la sección y avisa título/historial con `DovaVentanas.alNavegar`).
- La sesión es una sola: la ventana pide el token a la página principal (`window.DovaCompartido` en `api.js`), comparte el bloqueo y escucha el tiempo real de la principal (`tiempo-real.js`).
- Diseño mecánico: los accesos del escritorio (`app/core/escritorio.js`, `ACCESOS`, ícono con nombre sobre el fondo) incluyen: Nuevo turno y Pacientes (`app/components/accesos-rapidos.js`, `DovaRapido`), Nueva factura (`facturacion/nueva`) y Nuevo presupuesto (`presupuestos/nuevo`). El turno rápido usa `modalTurno({ soloDisponibles: true })` + `GET /api/agenda/disponibles` (`agenda/agenda.disponibles.js`); al crear con `soloDisponible: true` el servidor exige que el odontólogo esté en horario y libre. Pruebas: `tests/ui-accesos-mecanico.js`.
- Pruebas: `tests/ui-ventanas.js`. Para probar el contenido de una sección sin ventanas, una prueba puede abrir `/mecanico/index.html?ventana=1#<ruta>` en la misma pestaña después de entrar.

## Presupuestos e Informes
- Sección Presupuestos (`app/pages/presupuestos.js`, `GET /api/presupuestos`). El servidor exige la C.I. del paciente (o `pacienteCi` para cargarla) y al menos un ítem; valida odontólogo y tratamientos contra la clínica.
- Informes (`app/pages/informes.js`, `GET /api/reportes/informes/periodo?tipo=dia|semana|mes|anio`): resumen comparado con el período anterior (si está en curso, con el mismo tramo). Los reportes detallados quedaron como pestaña de Informes.
- Pruebas: `tests/informes-presupuestos.test.js`.

## Resumen del día, indicaciones y archivo de pendientes (0053)
- Resumen del día al dueño: `modules/resumen/` (`/api/resumen/config|vista|enviar`), uno por clínica y día en `resumenes_diarios`; corre con el cron de recordatorios. Correo con `utils/correo.js`, WhatsApp con la plantilla `resumen_diario`.
- Indicaciones después del tratamiento: `tratamientos.indicaciones`, `clinicas.indicaciones_auto`; envío en `mensajes.service` (tipo `indicaciones`, página `web/indicaciones.html#t=`), a mano con `POST /api/mensajes/indicaciones/:turnoId/enviar`.
- Archivar pendientes viejos: `modules/seguimiento/archivo.js`; estado `archivado` en `paciente_recalls` y `controles_programados` (no se borra nada, se restaura).
- Pantallas: `app/pages/avisos.js`. Pruebas: `tests/resumen-indicaciones.test.js`, `tests/ui-avisos.js`.

## Planes por clínica y panel de plataforma (0054)
- Plan de cada clínica: `clinicas.plan` (esencial/base/completo/premium), `modulos_extra`, `modulos_quitar`. Catálogo de módulos y plan mínimo en `config/planes.js`.
- Se aplica en UN solo lugar: `auth.repository.getPermisosEfectivos` saca los permisos de módulos que el plan no incluye (menú, pantallas y API se cierran juntos). Lo que no tiene permiso propio (web pública, envíos automáticos) usa `conModulo(...)`/`modulosHabilitados(...)`.
- Panel del dueño: `modules/plataforma/` (`/api/plataforma`, permiso sintetizado `plataforma.manage` solo para usuarios con `usuarios.proveedor`; no da acceso a datos de pacientes). Alta de clínica (roles, permisos, admin con clave temporal), plan, suspensión y pagos mensuales (`suscripcion_pagos`). `GET /api/clinica/plan` = "Mi plan".
- Suspensión: `clinicas.activa=false`; el login responde 403 `CLINICA_SUSPENDIDA` solo con la clave correcta y el middleware corta los tokens abiertos (el proveedor queda exento).
- Login por clínica: `clinicaSlug` en el cuerpo (por defecto `DOVA_CLINICA_POR_DEFECTO` o `dova`); la pantalla de ingreso tiene "Entro a otra clínica" (también `?clinica=`).
- Página web de cada clínica: `/c/<código>/` sirve los archivos de `frontend/web` (rutas relativas); `web.js` saca el código de la dirección y lo manda en `X-DOVA-Clinica` (en imágenes, `?clinica=`). En el backend, `clinicaPublica(ref)` con `{ slug }` o `{ id }`: lo que ya identifica al paciente (cuenta, enlace privado) usa SIEMPRE `{ id: <su clínica> }`, nunca la clínica por defecto. Enlaces en mensajes: `urlWeb(clinicaId, 'pagina.html#t=…')` de `utils/enlaces.js`, no armar `/web/…` a mano. `/web/` sin código solo si hay una clínica o `WEB_CLINICA_ID` (las pruebas viejas de reservas usan `WEB_CLINICA_ID=1`). El HTML de `/c/<código>/` sale con el nombre de la clínica (`modules/web/web.compartir.js`; una página pública nueva se suma a `PUBLICAS`, las demás llevan `noindex`). Pruebas: `tests/web-clinicas.test.js`, `tests/ui-web-clinicas.js`.
- Alta: `POST /plataforma/clinicas` acepta `pruebaMeses` (0 a 6). Precios de lista en `config/planes.js` (`PRECIO_PLAN`). Recorrido completo del primer día: `tests/ui-primer-dia.js`.
- Gestión de clientes (0065, 13/12/2026): `clinicas.contacto_nombre|contacto_telefono|contacto_correo`, `notas_plataforma` (solo el proveedor; la auditoría guarda "(cambiadas)", no el texto) y `prueba_hasta` (mientras dura, no hay deuda). Rutas: `GET /resumen` (activas, en prueba, esperado/cobrado del mes, deuda, quién debe, pruebas por vencer, sin uso hace 30 días, por plan, últimos 6 meses), `GET /cobros?mes=AAAA-MM`, `GET /clinicas/:id` (ficha: contacto, datos públicos, uso SOLO en números, usuarios, historial del panel), `POST /clinicas/:id/clave-admin` (temporal + `invalidarSesiones`; no la propia) y `POST /clinicas/:id/cerrar-sesiones`. Al entrar, el proveedor ve SOLO el panel (ver «Acceso de soporte»). Pantalla con pestañas Resumen (inicio del panel SIN montos, decisión de Sergio: saludo con estado del sistema, «+ Nueva clínica», franja de cantidades —activas, en prueba, con deuda, sin uso, pagos del mes—, tabla de clínicas que piden atención con «Ver todas», «Para hoy» con una fila por clínica y meses de atraso, y planes en barras; los montos quedan en Cobros del mes y en la ficha; deuda en ámbar y «Sin uso» en gris, solo dentro de `.dova-plat`) / Clínicas (búsqueda sin tildes, filtro, ficha con soporte) / Cobros del mes / Estado del sistema; el menú las lista en `subs`. Las clínicas de prueba no se pueden borrar (auditoría inmutable): las pruebas las dejan suspendidas y como demostración.
- Pantallas: `app/pages/plataforma.js`. Pruebas: `tests/plataforma.test.js`, `tests/plataforma-clientes.test.js`, `tests/ui-plataforma.js`.

## Acceso de soporte y modo panel (0066, 23/12/2026)
- La pantalla del dueño (proveedor) es el panel: `DovaSoporte.modo()` (`app/components/soporte.js`) da `panel` (sessionStorage `dova-modo`) y `router.js` abre Plataforma a pantalla completa; `body.modo-panel` esconde menú, anclados, tareas, buscador y la barra de la ventana; en modo panel no se carga el inicio de la clínica ni se restauran otras ventanas, y `DOVA.login` borra `dova-modo`/`dova-ventanas` (cada ingreso arranca en el panel). `?modo=clinica` (lo usan las pruebas) o «Ingresar» a su propia clínica entran al escritorio normal.
- Entrar a otra clínica: la clínica lo habilita en Configuración → Acceso de soporte (1 h, 4 h, 8 h, 1 día, 3 días; `clinicas.soporte_hasta`). Ficha de Plataforma → «Ingresar a la clínica» → `POST /api/soporte/ingresar/:clinicaId` marca la sesión (`sesiones.soporte_clinica_id`); el middleware arma `req.usuario` con la clínica atendida, permisos del rol admin de esa clínica según su plan (sin `plataforma.manage`) y nombre «(soporte de DOVA)». Se audita en las dos clínicas y se avisa a sus admins (`alertarAdmins`).
- Adentro: barra fija `#dova-soporte-barra` con «Volver al panel» (`POST /api/soporte/salir`). Si la clínica quita el permiso o vence, el siguiente pedido da 403 `SOPORTE_TERMINADO` y el front vuelve solo al panel. Quitar el permiso (`PUT /api/soporte/clinica {horas:0}`) corta al momento; el soporte no puede cambiarlo desde adentro.
- Legales: política de privacidad y cláusula 13 del contrato describen este acceso.
- DOVA no es una clínica (0067): la clínica técnica de la cuenta del proveedor tiene `clinicas.es_plataforma=true` (la migración y el seed la marcan) y no aparece en Plataforma (lista, resumen, cobros), ni se puede abrir, suspender, cargar demo o entrar como soporte (404). No se borran sus datos. `?modo=clinica` queda solo para las pruebas automáticas.
- Pruebas: `tests/soporte.test.js` (28), `tests/ui-soporte.js` (16).

## Configuración de cada clínica desde el panel (0068, 23/12/2026)
- Plataforma → ficha → «Editar configuración» (`configuracionClinica` en `app/pages/plataforma.js`): pestañas Datos y colores (los mismos campos de `clinica.service.actualizar`), Logo (el de comprobantes y web, `facturacion_config.logo`) e Integraciones. Backend `modules/plataforma/configuracion.js`, rutas `/api/plataforma/clinicas/:id/configuracion[/datos|/logo|/integraciones|/probar-whatsapp]`; se audita en la clínica como «<nombre> (DOVA)».
- Integraciones propias por clínica: tabla `clinica_integraciones` (token de WhatsApp y clave privada de Pagopar cifrados con `utils/secretos.js`, AES-256-GCM, clave `DOVA_CLAVE_SECRETOS` o derivada de `JWT_SECRET`). Nunca se devuelven: solo `••••••` + 4 últimos; campo vacío = conservar. `utils/integraciones.js` las tiene en memoria (`cargar()` al arrancar, `refrescar(cid)` al guardar).
- `whatsapp.configurado(clinicaId)`, `enviarPlantilla(..., { clinicaId })` y `pagopar.*(…, clinicaId)` usan las de la clínica o, si no tiene, las del servidor. Los envíos automáticos saltan las clínicas sin WhatsApp (`algunoConfigurado()` para arrancar). Firma y verificación del webhook de Meta siguen siendo las del servidor. El aviso de Pagopar busca el pedido por `hash_pedido` y valida la firma con las claves de esa clínica.
- Prueba: `tests/configuracion-clinicas.test.js` (23).

## Cobro online (0055)
- `modules/cobro-online/` + `proveedores/pagopar.js`. El paciente toca "Pagar ahora" en Mi pago (`POST /api/web/publico/pago/:token/online`) → `cobros_online` + pedido en Pagopar. La pasarela avisa a `POST /api/cobro-online/aviso/pagopar` (público): se valida la firma y SIEMPRE se reconsulta el pedido a Pagopar (pagado y monto exacto) antes de registrar el pago con `pagos.service.crear` (cuota + caja + historial). Idempotente (candado + estado).
- Casos raros quedan en estado `revisar` y avisan a quien tiene `cobranza.manage` (monto distinto, cuota ya pagada a mano). Panel: Finanzas → Cobro online (`cobro_online.manage`, módulo del plan Completo): encender/apagar, lista y "Volver a consultar".
- Claves SOLO por entorno: `PAGOPAR_PUBLIC_KEY`, `PAGOPAR_PRIVATE_KEY` (y opcionales `PAGOPAR_API_URL`, `PAGOPAR_PAGOS_URL`). Una pasarela por instalación. La URL de respuesta en el panel de Pagopar: `<PUBLIC_URL>/api/cobro-online/aviso/pagopar`.
- Adaptador escrito según la documentación de Pagopar y probado contra una pasarela falsa local; falta probarlo con una cuenta real (sandbox/producción) antes de ofrecerlo.
- Pruebas: `tests/cobro-online.test.js` (levanta la pasarela falsa en :4700; el servidor de prueba necesita `PAGOPAR_PUBLIC_KEY=pub-prueba PAGOPAR_PRIVATE_KEY=priv-prueba PAGOPAR_API_URL=http://localhost:4700`), `tests/ui-cobro-online.js`.

## Ortodoncia: tablero y cuotas (0056)
- Casos y visitas siguen en `/api/especialidades/orto-casos|orto-visitas` (ficha → Especialidades → Ortodoncia); ahora exigen el módulo `ortodoncia` del plan (`middlewares/modulo.middleware.js` → `exigirModulo`).
- `modules/ortodoncia/` (`/api/ortodoncia`, permisos `ortodoncia.view|manage`, dados a odontólogo y recepción): `GET /panel` (en tratamiento, controles atrasados, cuotas vencidas), `GET|POST /casos/:id/cuotas` (genera el plan de cuotas mensuales con el `planes-pago` de siempre y lo liga en `orto_casos.plan_pago_id`; así entran solas a Mi pago, cobro online, avisos de cobro y "quién debe").
- Pantalla: `app/pages/ortodoncia.js` (menú Ortodoncia y acción "Cuotas" en la ficha). Pruebas: `tests/ortodoncia.test.js`, `tests/ui-ortodoncia.js`.
- Comparador de fotos: `app/pages/clinica.js` (`comparar`, `DovaClinica.compararPaciente(pacienteId)`); lado a lado y descarga como JPG (canvas, sin datos del paciente). Prueba: `tests/ui-fotos-comparar.js`.
- El seed ahora reparte los permisos nuevos de cada versión a los roles de sistema de TODAS las clínicas (antes solo la primera).

## Consentimientos
- Firma en tablet (`modoFirma` en `app/pages/ficha-operativa.js`). Huella SHA-256 en `extras.service.js`.
- Disparadores en la base impiden modificar o borrar firmados (para borrar un paciente de prueba: `SET dova.borrando_paciente='on'`).

## Copias de seguridad
- `.github/workflows/copias.yml` (diaria, cifrada) y `scripts/restaurar-copia.sh`. Guía: `docs/COPIAS.md`.

## Deploy

- `git push` a `main` → Render despliega solo.
- Verificar con `gh api repos/serginola2007-ai/dova-dentcare/deployments?per_page=1` y el estado del último deploy.
- Variables nuevas de configuración: agregarlas en `render.yaml`/`render-pago.yaml` y documentarlas.
- Commits con autor `Sergio <serginola2007@gmail.com>`.

## Documentos de referencia

- `README.md`: instalación, variables, diseños, deploy.
- `CORRECCIONES.md`: historial de cambios por tanda.
- `SEGURIDAD.md`, `SECURITY-AUDIT.md`, `SECURITY-TESTS.md`: auditorías de seguridad y pruebas.

## Pendiente

- SIFEN: hecho, falta probarlo con el ambiente de pruebas real de la DNIT (clínica piloto). Cobro online: falta probar con Pagopar real.


## Avisos push (app instalable)
- `modules/push` (migración 0057 `push_suscripciones`, endpoint único: un dispositivo compartido pasa al último usuario que lo activa). Rutas `/api/push` (solo sesión): `GET /` estado + clave pública, `POST /suscripcion`, `POST /baja`, `POST /prueba`.
- `notificaciones.service.notificar` dispara además el push (fire-and-forget, nunca tumba el flujo). **Privacidad:** el push lleva título genérico ("Tenés un aviso nuevo en DOVA") + ruta, nunca nombres ni montos (pantalla bloqueada).
- Suscripciones caídas (404/410) se borran solas. Solo endpoints https. `setEnviador()` permite simular el envío en pruebas.
- Env: `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`; sin claves no se ofrece. Front: `DovaPWA.avisosHtml/activarAvisosUI` (Configuración), `sw.js` (`push` y `notificationclick` → `postMessage dova-ir` → `tiempo-real.js` navega). En iPhone requiere la app instalada en inicio.
- Pruebas: `tests/push.test.js` (18), `tests/ui-push.js` (8).


## Diseño único y modo claro / oscuro
- Solo existe el diseño `mecanico` (carpeta `frontend/mecanico`). `/moderno/`, `/minimalista/` y `/tecnico/` redirigen (301) ahí; el selector de diseño y su pantalla se eliminaron.
- Modo claro/oscuro: `usuarios.tema_preferido` (migración 0058), en la sesión como `temaPreferido`; `DOVA.actualizarTema(tema)` → `PATCH /usuarios/me/preferencias {tema}`; `DovaApp.aplicarModo(tema)` pone `data-theme` (light/dark), lo guarda en `localStorage('dova-tema')` y lo propaga a las ventanas (`DovaVentanas.aplicarTema`). **Solo se cambia en Configuración → Apariencia**: no agregar toggles en otras partes.
- Colores nuevos en el CSS: usar variables (`--white`, `--ink`, `--mec-*`), nunca hex fijos, o se rompe el modo oscuro. Pruebas: `tests/ui-mecanico.js`.
- Paleta DOVA "grafito y verde" (0062): grafito para la estructura (`--mec-escritorio` #3A4246, barras `--bordo-osc` #24292C) y un solo acento verde (`--mec-primario`/`--terracotta` #3E7C62; en oscuro #6DB592). Los nombres viejos de variables (`--terracotta`, `--bordo`, `--cobalto` en la web) se mantienen: solo cambiaron los valores. Rojo solo para errores, ámbar para avisos. Logo (13/12/2026): la palabra «dova» en minúscula dibujada con un mismo aro y trazo (d y a = aro + palo, o = aro con muesca en V arriba, en verde). Palabra: `frontend/iconos/logo-palabra.svg` (tinta + o verde) y `logo-palabra-blanco.svg` (sobre fondo oscuro: ingreso). Ícono = la o abierta sobre verde: `frontend/iconos/logo.svg` (maestro de los PNG y del botón «Menú», `LOGO` en `escritorio.js`). El diente angular queda solo como marca genérica de la clínica en la web pública y en Inicio (no es el logo de DOVA).


## Rentabilidad (Finanzas)
- `GET /api/finanzas/rentabilidad?desde&hasta&odontologoId` (permiso `rentabilidad.view`, módulo `comisiones` del plan; solo admin por defecto). `cuentas.service.rentabilidad`: producción por sesión realizada (como comisiones) − insumos de la sesión (`sesion_materiales` × `precio_compra`) − laboratorio (por odontólogo) − comisión. Por tratamiento no incluye laboratorio. Pantalla: Finanzas → Rentabilidad (`app/pages/finanzas.js`). Pruebas: `tests/rentabilidad.test.js`, `tests/ui-rentabilidad.js`.
- Producción, comisiones y rentabilidad se basan en **sesiones** (`sesiones_tratamiento`), que ahora se registran desde el plan (ficha → plan → "Registrar sesión"); completar etapas no cuenta como sesión.

## Kits de insumos por tratamiento (0059)
- `tratamiento_kits` (insumo + cantidad por sesión) y `sesiones_tratamiento.kit_aplicado`. `modules/inventario/kits.service.js`; rutas `GET /api/inventario/kits`, `GET|PUT /api/inventario/kits/:tratamientoId` (ver: `inventario.view`; guardar: `inventario.manage`; valida insumo y tratamiento contra la clínica).
- `planes.service.registrarSesion` valida fecha y odontólogo, y llama a `kits.aplicarASesion` (salvo `descontarKit: false`): descuenta con `registrarConsumoProcedimiento` (movimiento + auditoría), nunca dos veces la misma sesión, nunca deja stock negativo; si falta stock registra la sesión igual y devuelve `kit.faltantes`; avisa a los admins (`alertas.alertarAdmins`, tipo `inventario`) cuando algo llega al mínimo o faltó.
- Pantallas: Inventario → Kits por tratamiento (`app/pages/inventario.js`) y bloque de sesiones del plan (`app/pages/clinica.js planDetalle`). Pruebas: `tests/kits.test.js` (22), `tests/ui-kits.js` (7).
- Consumo al atender (0069, 23/12/2026): `kits.aplicarATurno` (llamado en `agenda.service.actualizar` al pasar a `atendido`) descuenta el kit del tratamiento + el kit base (`clinicas.kit_base`, `[{insumoId,cantidad}]`) con `registrarConsumoProcedimiento(…, 'turno', …)`; filas en `consumos_turno` (origen kit/base/correccion/devolucion), `turnos.kit_aplicado` evita descontar dos veces. Si ese día hay una sesión de plan del mismo tratamiento con kit aplicado, el kit del tratamiento no se repite (y al revés en `aplicarASesion`). Salir de `atendido` → `revertirTurno` (entradas «Devolución del turno #N»). Corrección: `PUT /api/inventario/consumos/turno/:id` (cantidades reales; la diferencia se descuenta o devuelve). También `GET|PUT /api/inventario/kit-base`, `GET /api/inventario/consumo?meses=` (por mes y días de stock) y `POST /api/inventario/kits-sugeridos` (crea insumos básicos con stock 0 y completa kit base y kits vacíos por nombre; nunca pisa). Pantallas: Inventario → Kits (kit base, sugeridos, «sin kit») y Consumo; detalle del turno atendido → «Insumos usados» + Corregir. Las ficticias se crean con kits sugeridos y stock. Prueba: `tests/kits-turno.test.js` (19).

## Controles periódicos y comisiones (0070, 23/12/2026)
- `modules/recalls/sugerencias.js` (`REGLAS`, `codigoSugerido`, `tipoSugerido`): control sugerido por nombre/categoría. Lo usan `tratamientos.service.crear` (solo si `recallTipoId` no vino en el cuerpo) y la importación. `tratamientos.recall_elegido = true` cuando la clínica eligió (crear con el campo o editarlo): no se vuelve a sugerir ni se cuenta en la puesta en marcha.
- `GET|POST /api/recalls/anteriores` (`recalls.manage`): vista previa y programación de controles desde el último turno atendido por paciente y tipo; nunca toca a quien ya tiene ese control. Botón en Seguimiento → Controles periódicos. La demo lo llama al final.
- Odontólogos: `comisionPorcentaje` opcional en alta/edición (exige `comisiones.manage`) crea o actualiza la regla general en `comision_reglas`. Sin porcentajes por defecto en clínicas reales (la demo sí trae).
- Puesta en marcha: `controles` y `comisiones` (opcional). Finanzas → Comisiones avisa los odontólogos activos sin regla.
- Pruebas: `tests/controles-comisiones.test.js` (22), `tests/ui-controles-comisiones.js`.

## Precios de a muchos (0071, 24/12/2026)
- `modules/tratamientos/precios.js` (`/api/tratamientos/precios/vista-previa|ajustes|ajustes/:id|ajustes/:id/deshacer`; `tratamientos.manage` para la lista base, `listas_precios.manage` para una lista). Porcentaje o monto, redondeo (`REDONDEOS`), categoría, elegidos uno por uno; ahora o programado (`aplicar_el`). Tablas `ajustes_precios` (regla + estado programado/aplicado/deshecho/cancelado) y `ajustes_precios_items` (antes/después).
- Deshacer solo revierte donde el precio sigue siendo el del ajuste. Programados: `aplicarProgramados()` al arrancar, cada hora, en el cron y al listar tratamientos. Presupuestos, cuotas y cargos guardan su precio: no cambian.
- Front `app/components/precios-masivos.js` (`DovaPrecios.abrir/historial`): Catálogo → Tratamientos y precios, y acción en cada lista de precios. Pruebas: `tests/precios-masivos.test.js` (23), `tests/ui-precios-masivos.js` (13).

## Pasar turnos de un odontólogo (24/12/2026)
- `modules/agenda/agenda.pasar.js` (`GET|POST /api/agenda/pasar`, `agenda.edit`). Vista previa: turnos `reservado|confirmado` del período y quién está libre a esa misma hora (horario propio o de la clínica, bloqueos, otros turnos, y lo ya asignado en la tanda). Propone: el que ya atendió al paciente → misma especialidad → el menos cargado. Sin nadie libre = reprogramar.
- Aplicar vuelve a verificar con candado (`agenda:odo:…`), deja historial del turno y auditoría, y devuelve el enlace de WhatsApp para avisar a cada paciente. `pacientesA` pasa también planes en curso, controles, controles postoperatorios, ortodoncia abierta y lista de espera.
- Desactivar un odontólogo con turnos por delante da 409 `ODONTOLOGO_CON_TURNOS` (salvo `conTurnos: true`). Front `app/components/pasar-turnos.js` (Catálogo → Odontólogos → «Pasar turnos», con «Desactivar» al final). Pruebas: `tests/pasar-turnos.test.js` (21), `tests/ui-pasar-turnos.js` (14).

## Factura electrónica SIFEN (0072, 24/12/2026)
- `modules/sifen/`: `sifen.service.js` (config, `validarAntes`, `emitir`, `reintentarPendientes`, `alAnular`, `consultar`), `certificado.js` (.p12 con node-forge), `firma.js` (xml-crypto, RSA-SHA256 + exc-c14n), `qr.js` (cHashQR con el CSC), `cliente.js` (SOAP 1.2 con TLS mutuo; `SIFEN_URL_BASE` solo en pruebas). XML con `facturacionelectronicapy-xmlgen` (MT v150).
- Se activa por clínica (`facturacion_config.modo_emision='electronico'`) solo con la configuración completa (`faltantes`). Entonces `facturacion.crear` emite tipo `factura_fiscal` (serie propia, `es_fiscal`), valida antes de guardar y manda al SIFEN; sin conexión queda `pendiente`/`enviado` y se reintenta cada 5 min y en el cron (72 h). Anular: cancelación (48 h) o inutilización. Una electrónica no admite nota de crédito interna ni cambio de cliente una vez en el SIFEN. `dFecFirma` en hora de Paraguay. En pruebas, el emisor sale con el texto que exige la DNIT.
- CSC, certificado y clave cifrados (`utils/secretos.js`); nunca se devuelven. KuDE: `facturacion.pdf.js` (QR con `qrcode`, CDC, leyendas) en A4 y ticket.
- Rutas `/api/facturacion/sifen[/geografia|/certificado|/activar|/probar]` (`facturacion.configurar`), `/:id/sifen/reenviar|consultar`. Front `app/components/sifen.js` (Configuración y bloque en el detalle). Guía `docs/SIFEN.md`. Falta probar con el SIFEN de pruebas real: la página de DOVA sigue diciendo «comprobantes».
- Nota de crédito electrónica (0073): `crearNotaCredito` sobre una `factura_fiscal` aprobada emite `notas_credito.tipo='nota_credito_fiscal'` (serie propia, `motivo_sifen`, tipo de documento 5 asociado por CDC; `itemsNota` reparte el monto por IVA como la factura). `sifen.emitirNota` comparte `procesar()` con la factura; rechazada = nota anulada + número inutilizado. Con notas vigentes la factura no se anula. KuDE `GET /api/facturacion/:id/notas-credito/:ncId/pdf`, reenvío `…/sifen/reenviar`.
- Pruebas: `tests/sifen.test.js` (45, levanta un SIFEN falso en :4710; el servidor necesita `SIFEN_URL_BASE=http://localhost:4710`), `tests/ui-sifen.js` (16).

## Rol Gerente (24/12/2026)
- Rol de sistema `gerente` en todas las clínicas (seed y `plataforma.crear`): todos los permisos de SU clínica (`PERMISOS_POR_ROL.gerente`), recortables por la clínica. Nunca `plataforma.manage` (sale de `usuarios.proveedor`), ni otras clínicas, ni tocar o crear administradores. Recibe los mismos avisos que el admin (`alertarAdmins`). Un rol propio previo con código `gerente` se respeta.
- Si se lo vincula a un odontólogo, atiende y tiene su agenda; Inicio ofrece «La clínica» / «Mi día» (`DovaInicio.enMiDia/initSelectorVista`, `sessionStorage dova-inicio-vista`). El odontólogo común ve siempre su día.
- Pruebas: `tests/gerente.test.js` (32), `tests/ui-gerente.js` (17).

## Página de DOVA (producto)
- `frontend/dova/index.html` + `dova.css` (sin JS) e imágenes en `dova/img/*.webp`. `/` → `/dova/`; el personal entra por "Ingresar" (`/mecanico/`). La app instalada NO pasa por la página: `start_url` es `/mecanico/?app=1` y `/?app=1` (instalaciones viejas) redirige a `/mecanico/`.
- Precios mensuales: Esencial Gs. 190.000, Base 290.000, Completo 450.000, Premium 690.000 (referencia: Dentalink desde US$29). Sección "Todo lo que incluye" (#incluye): 39 funciones reales en 6 grupos; no agregar funciones que no existan. Lo que lista cada plan sale de `config/planes.js` (`MODULOS.desde`): si cambia un módulo de plan, actualizar la página.
- DOVA emite comprobantes internos y, si la clínica la activa, factura electrónica (SIFEN), todavía sin probar con la DNIT real: en la página decir "comprobantes", nunca "facturas", hasta esa prueba. Toques de guaraní medidos y visibles (saludo "Mba'éichapa" en la portada, "Ñane retã", "Ñañomongeta" en el cierre, "Jajotopata", "Aguyje"); sin frases afectivas tipo "Rohayhu". Sección #paraguay: solo afirmaciones verificadas en el sistema.
- Contacto: WhatsApp 0982 645 463 (wa.me/595982645463), s.dova.py@gmail.com (correo de DOVA). No anunciar el cobro online hasta probarlo con Pagopar real. No anunciar copias de seguridad diarias hasta que `copias.yml` corra en verde.

## Inicio, celular y apariencia
- Inicio (recepción/admin): `seccionHoy`/`cargarHoy` en `app/pages/inicio.js` (`GET /api/agenda?desde=hoy&hasta=hoy`) y `filaAtender(..., nivel)` con `data-nivel` urgente/aviso; `DovaInicio.ordenarAtender` ordena después de que la extensión suma sus filas.
- `app/core/escritorio.js`: barra de estado con caja y próximo turno (se refresca cada 2 min) y barra de accesos del celular (`#mec-movil`, ≤768px).
- Letra: `usuarios.letra_preferida` (0060), `DOVA.actualizarLetra`, `DovaApp.aplicarLetra` (`data-letra` en `<html>` y ventanas; `zoom` sobre el contenido de `.dova-main`). Igual que el modo, solo en Configuración → Apariencia.
- Dentro de una ventana (`html.dova-modo-ventana`) el título de la sección se oculta: ya está en la barra de la ventana.
- Formatos: montos con espacio duro (`Gs.\u00a0`), horas con `hour12: false`.
- Pruebas: `tests/ui-visual.js`.

## Odontograma dibujado
- `app/components/odontograma.js` (`DovaOdontograma.html(datos, { pacienteId, puedeEditar, paciente })` + `activar(raiz)`; `datos` = `GET /odontograma/paciente/:id/datos` → `{ piezas, denticion, denticionElegida, denticionAutomatica }`). Dibujo SVG en línea de cada pieza (`FORMAS` sup1..sup8 / inf1..inf8; las temporales reusan formas al 74%; se espeja para el lado izquierdo y se da vuelta para abajo), alto 98 = pieza + esquema de 5 caras (`poligonosCaras`). Sin colores: estados como marcas de trazo y patrones (`rayado`, `cuadros`, `puntos`).
- Datos: una fila por pieza+superficie (`odontograma_piezas`, único). `general` = toda la pieza, `raiz` = endodoncia, y las caras `mesial|distal|vestibular|lingual_palatina|oclusal_incisal` (solo caries/restauración/sellante/fractura/sano; el servicio lo valida). Todo cambio queda en `odontograma_historial` y en auditoría.
- Vistas `boca` (arcadas en elipse; en mixta la temporal va por dentro) y `filas`; animación por `left/top/transform` con `--demora`. Piezas fuera de la dentición: clase `odo-fuera`. Vista en `localStorage('dova-odonto-vista')`; dentición en `pacientes.odontograma_denticion` (0061, NULL = automática por edad) vía `PUT /odontograma/paciente/:id/denticion`.
- Editor (`editorHtml`), historial (`GET /odontograma/paciente/:id/historial`, foto del día en el front + lista de cambios) e impresión (`DovaExt.imprimir` con SVG armado en filas). Cada pieza sigue siendo `<button class="dova-pieza pieza-<estado>" data-ver-pieza>` dentro de `.dova-odontograma-grid` (expediente y `presupuestoDesdeOdontograma` no cambian).
- Todas las rutas validan paciente (y odontólogo) contra la clínica (`exigirPaciente`). Pruebas: `tests/odontograma.test.js` (28), `tests/ui-odontograma.js` (37).

## Cargo automático al atender (0063)
- `modules/finanzas-ext/cargo-atencion.js` (`cargarAtencion`), llamado desde `agenda.service.actualizar` al pasar a `atendido` (también lo usa el flujo `finalizado`). Inserta en `ajustes_cuenta` tipo `atencion` (al debe) con `turno_id`, `tratamiento_id` y `odontologo_id`; índice único por turno. No carga si: plan en curso con ese tratamiento, presupuesto aceptado con ese tratamiento (último año), ortodoncia con caso abierto, sin tratamiento o precio 0, período cerrado, o `clinicas.cargo_al_atender=false` (`GET|PUT /api/finanzas/cargo-atencion`, en Finanzas → Cerrar meses).
- Todo saldo trata `('recargo','atencion')` como débito; el alta manual de ajustes NO acepta `atencion`. Producción/comisiones/rentabilidad suman las atenciones (`calcularComisiones`, detalle con `atencionId`). Portal: `cuenta()` devuelve `atenciones.pendiente/lista`.
- Lo pendiente de atenciones sale SOLO de `cargo-atencion.atencionesPendientes(clinicaId, pacienteId)` (total − pagos a cuenta sin cuota/presupuesto − ajustes de crédito): lo usan portal, Mi pago (`miPago().atenciones`) y avisos de cobro.
- Avisos de cobro de atenciones (0064, `cobranza_envios.tipo='atencion'`, `referencia_id` = atención más reciente: una nueva reinicia el ciclo): primer aviso a los 7 días (`ATENCION_PLAZO`), después como cuota vencida. `listar()` devuelve `atenciones`; rutas `/api/cobranza/atencion/:id/enviar|enlace`. La plantilla de WhatsApp es la de pago.
- Pruebas: `tests/cargo-atencion.test.js`, `tests/cobranza-atenciones.test.js`.
- Deuda por vencimientos (23/12/2026): en `cuentas.service.antiguedad` un presupuesto con plan de cuotas se parte en entrega (vence el día que se armó el plan, `planes_pago.creado_en`) y cuotas (cada una en su `vencimiento`); lo que el plan no cubre vence con el presupuesto. Lo futuro va en `aVencer` (no en tramos). `cuenta-corriente`, `antiguedad-deuda` (`vencido`, `aVencer`, `proximoVencimiento`, totales `conDeudaVencida`) y `GET /pagos/paciente/:id/resumen` (`saldoVencido`, `saldoAVencer`) lo devuelven. «Quién debe» lista por defecto solo lo vencido y el WhatsApp usa el vencido. Al financiar un presupuesto se puede cobrar la entrega en el momento. Prueba: `tests/deuda-vencimientos.test.js` (11).



## Guardar una sola vez, planes de cuotas y volumen (0074, 25/12/2026)
- `DOVA.post` junta pedidos idénticos en curso y manda `X-DOVA-Operacion`; si no hubo respuesta, el reintento usa el mismo número. `utils/operacionUnica.js` (llamado al final de `auth.middleware`) devuelve la respuesta guardada en `operaciones_unicas`, 15 min. No soltar la reserva cuando el navegador corta: el guardado sigue.
- Planes de pago: `POST /api/planes-pago/:id/anular {motivo}` (`planes_pago.manage`). Plan `cancelado`, cuotas sin pagar `anulada`. Toda consulta de cuotas por cobrar filtra las dos cosas. `pagos.anular` reabre la cuota (`reabrirCuota`). Un plan vigente por presupuesto.
- Deshacer (0075): salir de `atendido` anula el cargo (`cargo-atencion.anularAtencion`) y devuelve insumos; toda acción nueva que genere plata o stock necesita su inversa y un control en `tests/cuentas-cierran.test.js` (simulación al azar; `PASOS` y `SEMILLA` por entorno). Correrla después de tocar cobros, agenda, caja, facturas o stock.
- Agenda: `cancelado`, `no_asistio` y `reprogramado` liberan el horario en todas las consultas; reactivar un turno valida como si fuera nuevo. Después de tocar agenda o reservas web, correr `tests/agenda-simultanea.test.js`.
- Orden de candados: `presupuesto:cuenta:<id>` → `planpago:<id>` / `cuota:<id>` → `caja:<clínica>`. Dentro de `conCandado` no usar `try/catch` que siga después de un error de SQL: la transacción ya está perdida.
- Etiquetas: `<label>Texto</label><input>` se une solo (`DovaAyudantes`, observador). Lo pasado se atenúa con opacidad ≥ .82 y letra `--ink`, nunca gris claro.
- Sin base: `error.middleware` responde 503 `SIN_BASE`. En `api.js`, solo un 401/403 real cierra la sesión.
- Listas de toda la clínica: calcular en la base de una vez (nunca una consulta por paciente) y sin `LIMIT` silencioso. `atencionesPendientesDe(clinicaId, ids)`, `X.filasPorPartes(tbody, filas, fila, …)` para dibujar de a 100.
- CSV: siempre `celdaCsv` (`utils/texto.js`) o `X.descargarCsv`. Conexiones con `jit=off`.
- `integraciones.de()` devuelve claves vacías si no se pueden leer: nunca caer a las del servidor.
- Pruebas: `tests/simultaneos.test.js`, `tests/listas-largas.test.js`, `tests/claves-cifradas.test.js`, `tests/ui-plan-pago.js`.

## Demostración, datos y legales (29/11/2026)
- Datos de ejemplo: `modules/plataforma/demo.js` (`POST /api/plataforma/clinicas/:id/demo`, solo clínicas sin pacientes; botón «Cargar datos de ejemplo» en Plataforma). Usa los servicios de siempre. Teléfonos `0900…` (`demo.esTelefonoDemo`: `utils/whatsapp.js` no les manda) y correos `.invalid` (`utils/correo.js` no los envía); envíos automáticos apagados y `clinicas.config.demo=true`. Pruebas: `tests/demo.test.js`, `tests/ui-demo.js`.
- Clínicas ficticias (23/12/2026): `modules/plataforma/ficticias.js` (`PERFILES`: 6 clínicas con nombre, ciudad, plan, odontólogos, cantidad de pacientes, antigüedad y estado de pago). `GET /api/plataforma/ficticias` y `POST /api/plataforma/ficticias/:indice` (una por pedido; si el código ya existe devuelve `yaExistia`). Crean la clínica con `plataforma.crear`, la llenan con `demo.cargar(cid, actor, op)` (op: semilla, odontólogos, pacientes generados sin repetir, años, ciudades, dirección, horario, turnos por día), registran sus mensualidades y les dejan el acceso de soporte por un año. Marca `config.ficticia=true`: cuentan como clientes en el panel (no como demostración) y llevan la etiqueta «Ficticia» y su filtro. Botón «Clínicas ficticias» en Plataforma → Clínicas. Prueba: `tests/demo.test.js`. Ortodoncia de ejemplo en `demo.ortodoncia.js` (solo si el plan la incluye y hay ortodoncista). Para mostrar DOVA se usa San Roque.
- El seed marca como proveedor al admin protegido de la primera clínica si no hay ninguno (base nueva). Prueba: `tests/seed-proveedor.test.js`.
- Exportar todo: `GET /api/clinica/exportar-todo?formato=xlsx` (`modules/clinica/exportar-todo.js`, permiso `backup.manage`): una hoja por tabla con `clinica_id` y sus hijas por FK; excluye tablas del sistema (`EXCLUIR`) y columnas secretas (`COLUMNA_SECRETA`). Configuración → Tus datos. Prueba: `tests/exportar-todo.test.js`.
- Importar tratamientos: `modules/tratamientos/tratamientos.importar.js` (`/api/tratamientos/importar[/plantilla]`, `tratamientos.manage`), front `app/components/importar-tratamientos.js` (botón en Catálogo vía `tablaCrud({ botonesExtra })`). Importar pacientes acepta «Saldo anterior» (recargo `SALDO_MOTIVO`, una vez por paciente, exige `ajustes.manage`). Pruebas: `tests/importar-tratamientos.test.js`, `tests/importar-saldos.test.js`, `tests/ui-tus-datos.js`.
- Atenciones anteriores: `cargo-atencion.anteriores/cargarAnteriores` (`GET|POST /api/finanzas/cargo-atencion/anteriores`, `ajustes.manage`; mismas reglas que al atender salvo el interruptor). Finanzas → Cerrar meses. Pruebas: `tests/cargo-anteriores.test.js`, `tests/ui-cargo-anteriores.js`.
- Monitoreo: `utils/monitoreo.js` (errores 500 en memoria sin datos personales, aviso a proveedores cada 15 min como máximo), `/api/health` (vivo, lo usa Render) y `/api/health/completo` (con base, para UptimeRobot), `GET /api/plataforma/sistema` (modal «Estado del sistema»). Guía `docs/MONITOREO.md`. Prueba: `tests/monitoreo.test.js`.
- Legales: `frontend/dova/terminos.html`, `frontend/dova/privacidad.html` (Ley 7593/2025: la clínica es responsable, DOVA encargado), `frontend/web/privacidad.html` (aviso para pacientes) y `docs/legal/contrato-servicio.md`. Si cambia un proveedor (Render, GitHub, Meta, correo, Pagopar), actualizar la tabla de la política y la cláusula séptima.
- Copias: el workflow falla en rojo si faltan los secretos. Pendientes con cuentas externas: `docs/PASOS-PENDIENTES.md`.

## Operación confiable (0076, 25/12/2026)
- Todo lo automático se suma en `utils/tareas.js` (`ENVIOS`/`SIEMPRE`), nunca con un `setInterval` suelto: un solo servidor a la vez, resultado en `tareas_ejecuciones`, visible en Plataforma → Estado del sistema.
- Memorias por proceso (permisos, sesiones, credenciales): avisar a las demás instancias con `utils/instancias.js` (`avisar`/`alRecibir`/`alOlvidar`).
- SSL de la base: solo `config/ssl.js`. Copias: `scripts/copia.sh` (vuelca, cifra y prueba la restauración; rechaza una base que no sea local y vacía).
- Netlify: `scripts/preparar-netlify.js` + proxy del mismo origen; las cabeceras de `netlify.toml` tienen que seguir a `arranque/seguridad.js`. Prueba: `tests/ui-netlify.js` con `CORS_ORIGIN=http://localhost:4800`.

## Presupuesto interactivo (0077, 25/12/2026)
- `modules/presupuestos/propuesta.js`: opciones (`presupuesto_items.alternativa`), versiones (`presupuesto_versiones`, foto completa), aceptación por ítem, imágenes y `clinicas.financiacion` (solo simulación). Al aceptar en parte, `presupuesto_items` queda SOLO con lo aceptado; lo demás vive en la versión. Todo con el candado `presupuesto:cuenta:<id>`; el paciente manda la `version` que vio.
- Paciente: Mi pago (`propuestaHtml`/`activarPropuesta` en `web/web.js`). Clínica: `DovaPresupuestos.detalle(id)` se usa también desde la ficha.

## Compromisos de pago y órdenes de compra (0078, 25/12/2026)
- `modules/cobranza/compromisos.js`: el estado NUNCA se guarda, sale de los cobros entre un compromiso y el siguiente. `vigentes()` frena los avisos automáticos en `cobranza.listar`. Tipo `compromiso` en `cobranza_envios`.
- `modules/inventario/ordenes.js`: estados en `ordenes_compra`; recibir pasa SIEMPRE por `inventario.crearCompra` dentro del candado `orden:<id>`. `pronostico()` explica el motivo de cada sugerencia y no pide nada sin datos de uso (solo completa el mínimo). Permiso `compras.aprobar`.

## Bandeja de WhatsApp (0079, 25/12/2026)
- `modules/bandeja/` (`/api/bandeja`, `whatsapp.send`), pantalla `app/pages/whatsapp.js`. El webhook (`recordatorios.procesarWebhook`) guarda cada mensaje y su consecuencia en una sola transacción; `wa_mensajes.proveedor_id` único evita repetidos. La clínica sale de `bandeja.buscarClinica`: ante la duda, no se muestra a nadie.
- `espera_desde` manda en «Sin contestar»; una respuesta automática no lo limpia. Texto libre solo dentro de las 24 h.
- `conCandado`: si adentro se ataja un error de SQL, ahora falla al confirmar (antes se perdía en silencio). `DovaVivo.vivo(..., { siempre: true })` es solo para pantallas que conservan lo que se escribe.
- Pruebas con `bash` del servidor de WhatsApp falso: `tests/bandeja.test.js`, `tests/ui-bandeja.js`.

## Agenda inteligente (0080, 25/12/2026)
- `modules/agenda/agenda.inteligente.js` (`/api/agenda/sugerir|huecos|riesgo|inteligente/ajustes`): solo lee y propone. Los libres salen SIEMPRE de `web.calcularLibres`. El riesgo usa datos de antes de la fecha del turno, así la comprobación de 90 días es honesta; una señal nueva se suma en `puntuar` con su texto y su peso en `POR_DEFECTO`.
- Front `app/components/agenda-inteligente.js` (`seccion`, `enFormulario` dentro de `modalTurno`).

## Conciliación bancaria (0081, 25/12/2026)
- `modules/conciliacion/` (`/api/conciliacion`, permiso `conciliacion.manage`, módulo `cuentas_cobrar`): `extracto.js` lee el archivo; `sugerir` marca `segura` solo con un candidato nombrado y sin disputa. Todo lo que escribe va con el candado `conciliacion:<clínica>`. El cobro nuevo sale SIEMPRE de `pagos.crear`. Front `app/components/conciliacion.js`.
- Contraseñas: siempre `utils/claves.js` (`cifrar`, `comparar`), nunca `bcrypt` suelto. Dentro de `conCandado`, un contador de intentos se guarda devolviendo el error y lanzándolo AFUERA: lanzarlo adentro lo deshace.
- Celdas de tabla con varias partes: el router les pone `dova-celda-varias` (celular).
- Batería de seguridad: `tests/seguridad/preparar.js` crea usuarios y datos; el servidor va con `WEB_CLINICA_ID=1` y `DOVA_LOG` apuntando a su registro.

## Lista de espera y postratamiento (0082, 0083, 25/12/2026)
- `mensajes/espera.js`: `ordenar(lista, oferta, criterios)` decide a quién y por qué; `utils/preferencia.js` compara el texto libre de días y horario (si no se entiende, no descarta).
- `modules/postratamiento/`: se abre en `agenda.service` al pasar a `atendido` y se deshace al salir. `evaluar` son reglas fijas publicadas en `REGLAS`: si cambian, cambiar las dos. Página `web/como-seguis.html#t=`. Una comparación con una fecha que pasó por JavaScript lleva `date_trunc('milliseconds', …)`.

## Interesados (0084, 25/12/2026)
- `modules/interesados/` y `app/pages/interesados.js`. `desdeWeb` lo llama `web.consultar` y nunca la frena. La ficha se crea SIEMPRE con `pacientes.crear`; los pagos por origen se cuentan desde que llegó. Orígenes = `FUENTES` de pacientes: si se agrega uno, en los dos.

## Panel del dueño, calidad y costos (0085, 25/12/2026)
- `reportes/propietario.js`: nada se calcula dos veces; un aviso nuevo se suma en `avisos` con `ruta` y `sub`. `reportes/calidad.js`: una medida = una consulta que devuelve una fila por caso con `mal`; quien no tiene `rentabilidad.view` ve solo lo suyo.
- `rentabilidad`: siempre calcula toda la clínica y después filtra (los costos por mes se reparten entre todos). Insumos = `sesion_materiales` + `consumos_turno` neto. En `tablaCrud`, `alGuardar` REEMPLAZA la recarga: hay que volver a dibujar la tabla.

## Privacidad (0086, 25/12/2026)
- `modules/privacidad/`: `anotarAcceso` se llama en `GET /pacientes/:id` (sin frenar). Tabla nueva con `paciente_id`: decidir si va en la copia (`INTERNAS` si no), si obliga a conservar (`CONSERVAR`) y qué hace al borrar la ficha. Una exportación nueva filtra SIEMPRE con `COLUMNA_SECRETA`.
- No usar la clase `dova-ext-modal-form` fuera de un cuadro. El plazo de 30 días está en `PLAZO` y en `web/privacidad.html`: cambian juntos.

## Aprender DOVA (0087, 25/12/2026)
- Recorridos en `app/components/recorridos.js` (`L`): se suman ahí y en `LECCIONES` (`modules/capacitacion`). Si cambia un botón señalado, `tests/ui-capacitacion.js` falla: actualizar el `sel`. Un recorrido nunca guarda.

## Automatizaciones (0088, 25/12/2026)
- `modules/automatizaciones/`: `activadores.js` (consultas fijas; uno nuevo se suma ahí), `service.procesar()` corre cada 5 min desde `utils/tareas.js`. Clave única por regla y hecho. El correo NO va dentro de una transacción: lo que queda `en_curso` 30 min pasa a fallida y no se repite solo.
- Un parámetro usado en `SET col=$n` y en un `CASE` lleva tipo explícito (`$n::varchar`), si no Postgres falla.

## API pública (0089, 25/12/2026)
- `modules/api-publica/recursos.js` es la única fuente: rutas, validación, permisos y documentación. En la v1 se suma, no se quita ni se cambia. Nunca datos clínicos. Lo que escribe usa los servicios de siempre con `usuario = { id: null, nombre: 'API: …' }`.
- La clave no abre `/api/*` de las pantallas ni al revés.

## Dictado (0090, 25/12/2026)
- `app/components/dictado.js`: `organizar()` solo reparte palabras del profesional; nunca resumir ni completar. Nunca pasar de «equipo» a «servicio» por su cuenta. El texto no va al servidor hasta «Sumar a la consulta».

## Sucursales (0091, 25/12/2026)
- `utils/sede.js`: `filtro()` para listados, `elegida(cid)` para lo que ocurre en UNA (caja, cobro, stock; 400 `ELEGIR_SEDE`), `en(sede, fn)` para hacerlo donde pasó el hecho, `exigir()` contra tocar otra. La sucursal de un turno la pone el disparador `dova_turno_sede`, nunca el código. Sin filas en `sedes`, todo es NULL.
- Stock por sucursal = lotes (`dova_stock(insumo, total, sede)`); `insumos.stock_actual` sigue siendo el total. Un traslado es tipo `traslado`, no salida. Todo lo que se le dice a un paciente sobre dónde ir usa `dova_lugar(sede)`.
- Una prueba de sucursales crea su propia clínica con `tests/ayuda-sedes.js` (no se pueden deshacer en una compartida).
- En la base, hora de caja con `clock_timestamp()`: `now()` es la del inicio de la transacción.

## Volumen y accesibilidad (25/12/2026)
- Buscar por nombre de paciente en otra tabla: una sola consulta de ids (`busqueda.idsPorNombre`) y `= ANY(ids)`, nunca repetir el LIKE sobre turnos o cobros. Lo que recorre todas las fichas y se pide en Inicio va con `porMinuto` (seguimiento).
- `tests/ui-accesibilidad.js` (necesita `AXE`=ruta de axe-core) tiene que dar 0. Un enlace dentro de un texto va subrayado.

## Informes y seguimiento por sucursal (0092, 26/12/2026)
- Un listado o informe nuevo respeta la sucursal: columna propia (`sede_id`) si el hecho ocurrió en una; si es del paciente, `dova_sede_paciente(paciente_id)` en SQL o `sede.soloPacientes(filas)` sobre una lista ya calculada. En `centro.js`: `x.s(col)` y `x.pac(col)`. Las sucursales tienen que sumar el total: lo controla `tests/sucursales-informes.test.js`.
- Lo que es siempre de toda la clínica se calcula con `sede.enToda(fn)` y la pestaña lo dice con `DovaSedes.conAlcance('clinica', render)` (`pacientes` e `informe` para lo demás).
- Lo que alguien tiene que atender ya (urgencias) no se esconde por sucursal.
- Nombres de formas de pago: siempre `utils/metodos.js`, nunca una lista suelta. `tarjeta` es el código viejo de `tarjeta_credito`.

## Documentos y textos (26/12/2026)
- PDF nuevo: siempre con `utils/documento.js` (`crear` → `paciente`, `seccion`, `campo`, `tabla`, `totales`, `firmas`, `fin`) y su caso en `tests/documentos.test.js` (necesita poppler). Escribir en el margen de abajo sin poner `margins.bottom = 0` agrega hojas en blanco.
- Estados con `documento.estado()`, formas de pago con `utils/metodos.js`, porcentajes con `X.fmtPct`. Después de tocar pantallas, correr `tests/ui-textos.js`: tiene que dar 0.
- `pagos.resumenPaciente` devuelve `saldoPendiente` y `saldoAFavor` (no hay `saldo`).

## Cuenta del paciente (0093, 26/12/2026)
- Todo saldo sale de `dova_cuenta` (`sum(debe-haber)`), nunca de sumar tablas a mano. Un cargo nuevo se agrega en la vista (migración nueva) y en `cuentas.armarMovimientos`.
- Lo que el paciente ve para pagar sale de `finanzas-ext/por-pagar.js`. La suma tiene que dar el saldo de la ficha: lo controla `tests/cuenta-unica.test.js`.
- Un plan de cuotas sin presupuesto es un cargo por sí mismo; con presupuesto, solo un calendario.
- Quien recorre el esquema (exportar, privacidad) mira solo tablas (`table_type='BASE TABLE'`): `dova_cuenta` es una vista y no tiene `id`.

## Fechas (26/12/2026)
- Una columna `date` llega como texto (`config/db.js`): nunca `new Date('AAAA-MM-DD')` y después formatear en hora de Paraguay, da el día anterior. «Hoy» sale de `utils/recurso.hoyIso()`; en el front, `DovaExt.hoy()`.
- Una prueba que cambia `clinicas` directo en la base espera 16 s al restaurar: los permisos quedan 15 s en memoria.

## Campos de plata (26/12/2026)
- Todo `<input type="number">` con un importe lleva `data-monto` (`components/montos.js`); `data-monto="mixto"` si puede ser monto o porcentaje (`mixto: true` en `modalForm`). Nunca `step="1000"`. `tests/ui-montos.js` falla si queda uno suelto.
- El Chrome sin pantalla se cae al imprimir un PDF: una prueba que factura con «Imprimir al terminar» corta `/facturacion/<id>/pdf`.

## Fichas repetidas (0094, 0095, 26/12/2026)
- Cédula: siempre `utils/cedula.limpiarCi` antes de comparar; el disparador `dova_pacientes_ci` la limpia al guardar.
- `modules/pacientes/pacientes.unir.js`: mueve toda tabla con columna `paciente_id` (una nueva entra sola). Si la tabla nueva admite UNA fila por paciente, va en `APARTE` con su propia regla, y también en `deshacer`. La ficha unida queda `activo=false, unida_a=<id>`: no se restaura, se deshace la unión.
- Un consentimiento firmado cambia de ficha solo con `dova.uniendo_fichas='on'`; su huella usa `paciente_firma_id`. En un disparador, `current_setting(x, true)` puede dar NULL: siempre con `COALESCE`.

## Teléfonos (26/12/2026)
- Número para WhatsApp: `utils/mensajes.normalizarTelefonoPy` en el servidor y `DovaAyudantes.telWhatsapp` en pantalla; son la misma función y `tests/telefonos.test.js` falla si se separan o si una pantalla lo arma por su cuenta.
- Unir y separar bloquean primero los registros (`FOR NO KEY UPDATE`) y después los pacientes: ese orden evita que se crucen las esperas. El disparador `dova_ficha_vigente` (0096) redirige las altas a la ficha vigente; una tabla nueva importante se suma ahí.

## Archivos con versión (27/12/2026)
- `src/arranque/archivos.js` pone `?v=<huella>` a los scripts y estilos de cada página y los sirve comprimidos y para siempre. La versión sale del contenido: no hay que subir nada a mano. `VERSION` de `sw.js` solo se sube si cambia `sw.js` o un ícono; los scripts nuevos van en `mecanico/index.html` y el precache los toma de ahí.
- `core/ingreso-pronto.js` dibuja el ingreso antes de cargar el resto: lo que use la pantalla de ingreso tiene que estar arriba de ese archivo.

## Buscar y escribir (27/12/2026)
- Buscar personas por nombre: siempre `utils/nombres.js` (`${nombreDe('p')} LIKE ALL($n::text[])` con `palabras(q)`). Un parámetro que queda sin usar en la consulta la hace fallar: agregarlo solo donde se usa.
- Cantidades: `cant(n, 'turno(s) pendiente(s)')` (`DovaAyudantes.cant` y `utils/texto.js`), nunca «turno(s)» a la vista.
- Ficha: lo de todos los días en el encabezado; lo que casi no se usa, en `<details class="dova-mas">`. `GET /pacientes?resumen=1` y `/pacientes/:id?resumen=1` agregan visitas y saldo según permisos (`tests/pacientes-lista.test.js`).
- Buscador de paciente en un formulario: `DovaTurnos.activarBuscadorPaciente(form, alElegir, { conAlta: true })` deja cargar a la persona ahí mismo; sin `conAlta` donde no corresponde crear fichas (privacidad, conciliación).
- Una ventana con texto que se puede perder define `window.DovaSinGuardar` (async, `true` = falta guardar; mira `form.isConnected`): la X y «Salir» preguntan. Lo que se guarda solo reintenta si `!e.status || e.status >= 500`.
- Un turno tiene un solo borrador de historia por profesional (`historia.service.crear`). `GET /agenda?conSaldo=1` agrega `paciente_debe` (lo vencido) a los atendidos.

## Todo o nada (0097, 29/12/2026)
- Varias escrituras que van juntas: `conCandado`. Lo que sale para afuera o vacía memorias (push, avisos a otras instancias) va con `alConfirmar(fn)` de `config/db.js`: corre después del COMMIT. Nunca llamar a un servicio externo con el candado tomado (ver `cobro-online.iniciarConEnlace`: anotar, llamar, guardar).
- Lo que se comprobó antes del candado se vuelve a comprobar adentro. `verificarBloqueoContable` se llama dentro de la transacción que escribe.
- Turno: todo cambio de estado va con `turno:mover:<id>`; insumos de un turno con `turno:kit:<id>` y después `clavesInsumos(...)` (todos juntos, así se ordenan).
- `utils/recurso.js`: `antesDeGuardar`, guardar y `despuesDeGuardar` van en una sola transacción.
- Tareas automáticas: `latido` y `dueno` en `tareas_ejecuciones`; otro servidor la toma a los 10 min sin latido.
- Pruebas: `tests/cruces.test.js`, `tests/integridad-simultanea.test.js`, `tests/sesiones-atomicas.test.js`.

## Página de DOVA en Netlify (29/12/2026)
- `node scripts/pagina-netlify.js [carpeta]` arma el sitio desde `frontend/dova` (los botones «Ingresar» van a `DOVA_SISTEMA_URL`). Proyecto `dova-py` (https://dova-py.netlify.app). `/dova/` en Render sigue andando: si cambia la página, publicar las dos.
