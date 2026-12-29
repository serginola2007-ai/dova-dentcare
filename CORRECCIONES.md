# Correcciones tras la simulación de 1 año

La simulación de un año de uso intensivo (ver informe PDF) encontró 12 errores. **Los 12 están corregidos** en esta versión. Abajo, qué cambió en cada uno y cómo se comprobó.

Al desplegar, Render corre solo las migraciones nuevas (`0021`, `0022`) y el seed: no hay que hacer nada a mano.

---









## Auditoría de lo que pasa a la vez (29/12/2026)
Segunda opinión externa sobre todo el código, dos rondas: cada hallazgo se comprobó acá con una prueba antes de tocar nada. De 17, 15 eran reales (varios, difíciles de que ocurran) y están corregidos; 2 no aplicaban.
- **Turnos:** atender y cancelar en el mismo instante podía dejar insumos descontados sin el cargo, o un turno cancelado con el cargo puesto. Ahora el segundo recibe el aviso de que otra persona lo cambió. Cuatro toques en «Atendido» dejan un solo cargo y una sola línea en el historial.
- **Cobros:** anular un cobro es todo o nada (cobro, cuota, caja y factura), y el cierre contable se respeta aunque se cierre en ese momento.
- **Compras:** no aceptan precios negativos ni inválidos; si algo falla no queda la compra a medias.
- **Facturas:** no se emite una nota de crédito sobre una factura que se está anulando.
- **Cobro online:** no se cobra una cuota que se está anulando, y una pasarela lenta ya no ocupa la base.
- **Insumos:** corregir lo usado en un turno dos veces a la vez descontaba de más. Kits y devoluciones también son todo o nada.
- **Sesiones:** cambiar una clave o quitar un permiso cierra todo junto. **Coberturas:** siempre queda una sola principal. **Pasar pacientes** de odontólogo no queda por la mitad. **Código de la web:** vale solo el último.
- **Tareas automáticas:** una que tarda mucho avisa que sigue viva, así otro servidor no la repite.
- **Avisos al celular:** salen recién cuando lo que avisan quedó guardado.
- **Datos de ejemplo para mostrar DOVA:** traían la pantalla de Ortodoncia vacía. Ahora vienen 7 casos con controles y cuotas (dos atrasados, dos con deuda), dos meses completos para comparar, presupuestos con fecha real y sin el cartel de «Puesta en marcha».
- **Página de DOVA** lista para publicarse aparte, en Netlify (`docs/DESPLIEGUE.md`).
- Pruebas nuevas: `sesiones-atomicas` 5/5, `integridad-simultanea` 13/13, `cruces` 12/12; `cobro-online` 37/37. Con el código anterior fallan. Migración `0097`. Batería completa sin fallas (130 corridas) y seguridad: 785 rutas sin anomalías, 273 relaciones sin cruces entre clínicas, 5.500 pedidos con IDs ajenos sin ningún cambio.

## Pacientes más a mano (27/12/2026)
- **Ficha:** arriba quedan Iniciar consulta, Dar turno, Cobrar y WhatsApp; «Unir con otra ficha» y «Eliminar paciente» pasaron a «Más». El resumen dice la última visita, el próximo turno y las veces que faltó (antes decía «Sin consultas» aunque hubiera venido, si nadie había escrito la evolución).
- **Lista:** muestra última visita, próximo turno y saldo (cada dato solo a quien tiene ese permiso), el total y «Ver más»: antes cortaba en 50 sin avisar. Se puede ordenar por los últimos cargados.
- **Buscar por nombre** funciona igual en todas las pantallas: palabras en cualquier orden y salteadas, sin tildes, y escritas como suenan (Gomes/Gómez, Benites/Benítez, Bera/Vera, Ernán/Hernán).
- Cantidades bien escritas («1 turno», «3 turnos» en lugar de «turno(s)»), fechas siempre dd/mm/aaaa, importes y encabezados alineados, tablas como tarjetas con título en el celular.
- Pruebas: `pacientes-lista` 23/23 (nueva), `ui-ficha-acciones` 22/22 (nueva), `busqueda-pacientes` 17/17, `cuentas-cierran` 20/20, barrido sin fallas.

## Cierre del 27/12/2026: pruebas de todo junto
- Batería completa (unas 130 pruebas). Encontró dos cosas, ya corregidas: un desborde en Configuración en el celular y, los domingos, un turno cargado para hoy que quedaba en la semana de al lado.
- Marcar «Atendido» un turno de otro día pide confirmación (carga el tratamiento a la cuenta y descuenta insumos).
- Tablet: la agenda arranca en el día de hoy; el nombre de la sección no se repite.
- Seguridad: 785 rutas sin anomalías, ninguna relación cruzada entre clínicas (273 revisadas).

## Página de la clínica: horarios que no se contradicen (27/12/2026)
- La página podía ofrecer turnos a las 12:00 y decir que la clínica cierra de 12 a 14: pasa cuando un profesional tiene cargado un horario más amplio que el publicado. Ahora Página web → Configurar la página lo avisa, con nombre, día y hora (no lo cambia solo: puede ser a propósito).
- Las clínicas de ejemplo y ficticias nuevas usan el mismo horario en la clínica, los profesionales y los turnos.
- «Próximos horarios libres» muestra mañana y tarde, no solo las primeras horas. En el celular, el nombre y el menú van en un renglón.
- Prueba nueva: `horario-pagina` 8/8; `demo` 33/33.

## Un día de trabajo, con internet lento (27/12/2026)
Se recorrió el día de recepción y el de la odontóloga por la pantalla, con demoras y cortes de internet. Se corrigió lo que trababa:
- **Llama alguien que no es paciente:** se lo carga dentro del mismo turno (nombre, apellido y teléfono), sin perder lo ya completado; avisa si ya hay una ficha parecida y deja elegirla. También en presupuestos, lista de espera y seguimiento. La búsqueda se maneja con el teclado.
- **Inicio:** cada turno de hoy tiene su próximo paso al costado: «Llegó» → «Pasó al sillón» → «Terminó» → «Cobrar» (con lo que debe hoy; las cuotas que no vencieron no cuentan). De la llegada al cobro son 5 toques, sin salir de Inicio.
- **Agenda:** «Cobrar» en el turno atendido. Tocar «Llegó» dos veces ya no reinicia la espera, y un turno que se había marcado atendido por error ya no queda «finalizado».
- **Se corta internet en plena consulta:** el aviso se ve donde se está escribiendo, se guarda solo cuando vuelve la conexión, una respuesta perdida no crea dos consultas, y cerrar la ventana o salir pregunta antes de perder el texto. También al cerrar un presupuesto a medio armar.
- Pruebas nuevas: `ui-paciente-en-el-turno` 22/22, `turno-paso-a-paso` 11/11, `ui-turno-paso-a-paso` 18/18, `ui-consulta-sin-internet` 11/11.

## Revisión pantalla por pantalla (27/12/2026)
- **Agenda:** los domingos sin turnos abre en la semana que empieza, no en la que ya pasó.
- **Historial de cambios:** cada acción con nombre claro («Contraseña equivocada», «Reserva desde la página») en lugar del nombre interno, y la lista de acciones por orden alfabético.
- **Celular:** botones y campos del mismo alto y ancho, filtros en dos columnas, gráficos con números legibles, pestañas de Usuarios iguales a las demás, y las pestañas se desvanecen solo si queda algo por ver.
- **Computadora:** franja de Seguimiento sin hueco, menús de dos renglones con aire, aviso de WhatsApp sin conectar en ámbar (no es un error), importes alineados en Caja e Inventario.
- **Menú:** escribir muy rápido después de abrirlo ya no borra lo escrito.
- Pruebas: barrido y accesibilidad sin fallas, `ui-ventanas` 50/50, `ui-visual` 20/20, `ui-mecanico` 40/40, `ui-unir-fichas` 34/34.

## Carga rápida (27/12/2026)
- Con internet flojo, el ingreso aparece en **1 segundo** (antes casi 4): se dibuja primero y el resto baja mientras se escribe la contraseña. Si se toca «Ingresar» antes de que termine, espera y entra solo.
- La segunda vez abre en **0,3 segundos** y las ventanas ya no vuelven a preguntar por 80 archivos cada cinco minutos: cada archivo se baja una sola vez, hasta que cambie.
- La app instalable bajaba todo dos veces en la primera visita; ahora una.
- Los archivos salen comprimidos de antemano: menos trabajo para el servidor.
- Prueba: `ui-velocidad.js` (17, con internet flojo simulado y sin conexión).

## Detalles de calendario e informes (26/12/2026)
- Quien nació un 29 de febrero aparece en Cumpleaños el 28 en los años que no son bisiestos (antes no aparecía nunca).
- En los informes, dos odontólogos, tratamientos o insumos empatados salen siempre en el mismo orden.

## Teléfonos como se escriben de verdad (26/12/2026)
- **Corregido:** con dos números en el campo («0981… / 0971…»), con «+595 0981…» o con una cifra de menos, DOVA armaba un número que no existe y el recordatorio se perdía. Ahora usa el primer celular válido, y si no hay ninguno lo dice en vez de mandarlo a la nada.
- **Corregido:** el mensaje de WhatsApp desde la ficha y desde órdenes de compra podía abrir un enlace sin el código del país.
- Al cargar un celular con cifras de más o de menos aparece un aviso (no impide guardar).
- La bandeja de WhatsApp reconoce al paciente aunque tenga dos números en el mismo campo.
- Prueba: `telefonos.test.js` (24 formas de escribirlo; también controla que la pantalla y el servidor hagan la misma cuenta).

## Fichas repetidas y cédula sin puntos (0094 a 0096, 26/12/2026)
- **Nuevo: unir fichas.** Pacientes → «Fichas repetidas» propone las que podrían ser la misma persona, las muestra lado a lado con su cuenta y se elige cuál queda. Pasan turnos, cobros, historia, odontograma, fotos, consentimientos y la cuenta web. También desde la ficha («Unir con otra ficha»).
- No se borra nada y **se puede deshacer**. Las alergias y los medicamentos de las dos se suman. La deuda final tiene que ser la suma exacta; si no, no se hace nada. Los consentimientos firmados conservan su firma válida.
- **Corregido:** «4.567.890» y «4567890» podían ser dos fichas del mismo paciente. Si recepción cargaba la cédula con puntos, al reservar por la web se le abría otra ficha. Ahora se guarda siempre sin puntos y se encuentra escrita de cualquier forma.
- **Corregido:** en el celular, el nombre del paciente quedaba a la derecha en la lista.
- La 0094 quita los puntos a las cédulas ya cargadas; si dos fichas chocan, las deja como están y aparecen en «Fichas repetidas».
- Si al separar hay un cobro hecho después sobre una cuota de la otra ficha, el cobro se va con su cuota.
- Lo que se estaba guardando justo en el momento de unir va a la ficha vigente (0096), aunque otra computadora tuviera abierta la anterior.
- Permisos: hace falta poder editar y eliminar pacientes (administrador y gerente).
- El inventario de rutas de las pruebas de seguridad ahora sale de la aplicación misma: había 26 que ninguna corrida miraba (todas estaban bien protegidas). 785 rutas, 0 anomalías.
- Pruebas: `unir-fichas.test.js` (44), `ui-unir-fichas.js` (34) y dentro de la simulación `cuentas-cierran.test.js` (20.000 operaciones de a cinco a la vez, uniendo y separando fichas en el medio: todas las cuentas cierran).

## Montos escritos con puntos (26/12/2026)
- **Grave, corregido:** escribir «150.000» en un cobro, un gasto, un presupuesto o cualquier importe guardaba **Gs. 150**, sin avisar. Ahora los puntos de miles se aceptan, escritos o pegados («Gs. 1.500.000» también), en todos los campos de plata.
- Debajo del campo se lee el monto con puntos antes de guardar.
- **Corregido:** abrir la caja o cargar un precio con un número que no fuera de miles redondos (12.500) daba error.
- La rueda del mouse ya no cambia un número sin querer.
- Prueba: `ui-montos.js` (21; también avisa si se agrega un campo de plata sin marcar).

## Fechas que se corrían un día (26/12/2026)
- **Corregido:** en Plataforma, el fin de la prueba gratis y la fecha de los pagos se mostraban un día antes. Al guardar los datos de una clínica, su prueba **perdía un día cada vez**, y el último día ya figuraba vencida.
- **Corregido:** la última noche del mes (después de las 21) el panel contaba un mes más de deuda y el consumo de insumos mostraba el mes siguiente.
- La edad en el odontograma y en periodoncia se calcula con la hora de Paraguay, no con la del servidor.
- Pruebas: 4 casos nuevos en `plataforma-clientes.test.js` (33). `ortodoncia.test.js` y `cobro-online.test.js` ya no dejan permisos viejos en memoria para la prueba que sigue.

## Una sola deuda para cada paciente (0093, 26/12/2026)
- **Grave, corregido:** las cuotas de **ortodoncia** no se cargaban en la cuenta del paciente. No aparecían en «Quién debe» ni en los reportes de saldos y, al cobrar una cuota, la ficha mostraba un saldo a favor que no existía.
- **Corregido:** desde su celular el paciente no veía la entrega que le faltaba de un presupuesto en cuotas, los recargos ni el saldo anterior importado. Lo que ve y lo que dice la ficha ahora es lo mismo, y si tiene plata a favor se le avisa.
- **Ortodoncia que ya está en un presupuesto:** al generar las cuotas se elige el presupuesto, para no cobrar dos veces. Si ya se generaron aparte, el cuadro de cuotas ofrece unirlos.
- Todos los saldos salen de una sola vista de la base, `dova_cuenta`. La migración 0093 solo la crea: no toca datos.
- Un saldo anterior importado se ve en Mi pago, pero no dispara mensajes automáticos por su cuenta.
- **Al actualizar:** los pacientes con ortodoncia en cuotas van a figurar debiendo lo que les falta. Si alguno pagó la entrega inicial y no se registró, hay que cargar ese cobro.
- Fechas con hora siempre en formato de 24 horas (varias pantallas y facturas decían «8:19 p. m.»); el aviso de un cobro online con monto distinto muestra los montos con puntos.
- Pruebas: `cuenta-unica.test.js` (34: la misma deuda preguntada de seis maneras, en 15 situaciones y en toda una clínica), `ui-portal.js` (33: portal, Mi pago y página pública, en celular y computadora).

## Documentos impresos rehechos (26/12/2026)
- **Grave, corregido:** el PDF «Estado de cuenta» decía siempre «Saldo pendiente: Gs. 0», aunque el paciente debiera. Ahora muestra los mismos movimientos y el mismo saldo que la ficha, con lo vencido y lo que falta vencer.
- **Corregido:** el recibo, el presupuesto, el plan, el consentimiento, la historia y los reportes en PDF imprimían **una hoja en blanco de más por cada hoja**. El total del presupuesto se partía en dos renglones y los encabezados de la tabla salían desalineados.
- **Corregido:** el recibo y la cuenta mostraban códigos («tarjeta_credito», «en_proceso»). Los porcentajes salen con coma en todas las pantallas.
- **Un solo diseño** para todos (`utils/documento.js`): hoja A4, logo, RUC y sucursal; recuadro con tipo, número y fecha; tablas que siguen en la hoja siguiente con su encabezado; número de página; sello en los anulados.
- El recibo suma el monto en letras, la cuota, quién cobró y el saldo. El presupuesto suma el profesional, el vencimiento, las observaciones y el lugar para firmar.
- Un tipo de control nuevo ya no pide un «código interno».
- Pruebas: `documentos.test.js` (26: cada documento, textos larguísimos, logo dañado y 37 estados de cuenta contra la ficha) y `ui-textos.js` (busca códigos internos, fechas al revés y decimales con punto en unas 300 vistas, con las fichas de pacientes).

## Informes, Seguimiento y Finanzas por sucursal (0092, 26/12/2026)
- Con una sucursal elegida arriba, **Informes, los reportes detallados (y sus PDF, Excel y CSV), Seguimiento, Quién debe, Avisos de cobro, Compromisos y los avisos de Inicio** muestran solo lo de esa sucursal, y la pantalla dice de cuál. Las sucursales suman siempre el total de la clínica.
- Turnos, cobros y caja cuentan donde ocurrieron. Lo que es del paciente (deuda, controles, presupuestos, facturas, paciente nuevo) va a la sucursal de su último turno; quien todavía no tuvo turno, a la principal.
- **Siguen siendo de toda la clínica**, y lo aclaran: Panel del dueño, Calidad clínica, Comisiones, Rentabilidad, Metas y Conciliación bancaria. También el resumen del día y todos los envíos automáticos.
- Una molestia urgente después de un tratamiento se ve desde cualquier sucursal hasta que alguien la atienda.
- **Corregido:** en los informes, «Tarjeta de crédito» salía como `tarjeta_credito`, y el filtro por tarjeta de crédito del reporte de cobros traía solo los registros viejos. Ahora se usan los nombres que puso la clínica.
- **Corregido:** «Asistencia, ausencias y ocupación» dejaba vacías las horas disponibles si el horario estaba cargado en cada profesional y no en la clínica.
- **Corregido:** el resumen del día podía decir que la caja estaba cerrada con otra sucursal abierta.
- La migración 0092 agrega una función y no toca datos.
- Pruebas: `sucursales-informes.test.js` (33), `ui-sucursales-informes.js` (19). Con 50.000 pacientes, ninguna de estas pantallas pasa de un segundo.

## Volumen, accesibilidad y manuales (25/12/2026)

- **Medido con una clínica de 50.068 pacientes, 133.723 turnos, 116.647 cobros y 5.030 insumos:** 185 consultas, mediana 3 ms, una sola pasa de 1 segundo (Panel del dueño, 1,4 s).
- **Corregido:** la búsqueda general recorría todas las fichas cinco veces por pedido. Con 10 personas trabajando a la vez, el 5 % más lento tardaba 2,4 s; ahora 0,3 s. Con 30, la mitad de los pedidos tardaba 1,2 s; ahora 0,03 s.
- **Corregido:** pedir los cobros sin fechas traía todos los años (40 MB); ahora, los últimos 90 días.
- **Corregido (accesibilidad):** contraste bajo en filas inactivas y textos de ayuda, enlaces que solo se distinguían por el color y botones cuyo nombre no coincidía con lo que se lee. Prueba nueva `ui-accesibilidad.js`: 213 pantallas en claro y oscuro, sin problemas graves.
- Los manuales de cada rol incluyen las funciones nuevas. La página de DOVA lista automatizaciones, sucursales y API en su plan.

## Sucursales (0091, 25/12/2026)

- **Nuevo:** una clínica puede tener varias sucursales en la misma cuenta (menú «Sucursales», plan Premium). **Cada una tiene** su agenda, sillones, caja y stock; **comparten** pacientes, historia, precios, profesionales e informes. Quien no agrega sucursales no nota ningún cambio.
- Arriba se elige en cuál se está trabajando, o «Todas». Cobrar, abrir caja o mover stock pide una; si no se eligió, avisa antes de guardar.
- Al agregar la segunda, todo lo cargado queda en la que ya funcionaba.
- Un profesional puede atender en otra sucursal algunos días. Los turnos, también los de la página web, caen en la de ese día; si llevan sillón, manda el sillón. La disponibilidad cuenta los sillones de cada una.
- A cada persona se le puede asignar una o varias: no ve ni toca la agenda, la caja ni el stock de otra. Las fichas de pacientes son de toda la clínica.
- Traslado de insumos con su lote y vencimiento, y comparación entre sucursales con el total.
- El recordatorio y la página del turno le dicen al paciente a qué sucursal ir.
- **Corregido:** si un cobro y el cierre de caja llegaban en el mismo instante, el cobro podía quedar con una hora posterior al cierre aunque hubiera entrado antes. Los montos eran correctos; ahora la hora también.
- **Límite conocido:** «Seguimiento», «Finanzas» e «Informes» muestran toda la clínica; por sucursal está «Comparar».
- Migración 0091 (solo agrega). Pruebas: `sucursales.test.js` (42), `ui-sucursales.js` (21).

## Dictado clínico (0090, 25/12/2026)

- **Nuevo:** botón «Dictar» en la consulta. El profesional habla o escribe, DOVA reparte lo dicho en los campos (motivo, diagnóstico, procedimientos, piezas…) y muestra una propuesta para corregir. Recién al confirmarla se suma al borrador; la consulta se firma aparte, como siempre.
- **No inventa:** reparte con reglas fijas, en el mismo equipo y sin IA. Lo que no reconoce queda «sin ubicar», y avisa lo que falta: medicación sin dosis, una pieza que no existe, o un medicamento que coincide con una alergia registrada (compara el nombre; no conoce familias de medicamentos).
- **Privacidad:** apagado por defecto. En Configuración la clínica elige: sin voz, solo reconocimiento en el equipo, o el servicio de voz del navegador (manda el audio a su fabricante, y hay que autorizarlo). Si el equipo no puede, no se pasa solo al servicio externo. Queda quién lo autorizó. Política de privacidad y contrato actualizados.
- Falta probarlo con un micrófono real: acá se probó con un reconocimiento simulado.
- Migración 0090: `clinicas.dictado_modo`, `dictado_autorizado_por`, `dictado_autorizado_en`. Prueba: `ui-dictado.js` (26).

## API para integraciones (0089, 25/12/2026)

- **Nuevo:** `/api/publica/v1`, para conectar otros sistemas. 14 operaciones: tratamientos, profesionales, pacientes (datos de contacto), horarios libres, turnos (reservar, confirmar, cancelar), cobros e interesados. **Nunca entrega datos clínicos.**
- Menú «Integraciones» (permiso `api.manage`, plan Premium): cada sistema tiene su clave, con permisos, vencimiento y pedidos por minuto. La clave se ve una sola vez; en la base queda su huella. Darla de baja corta en el momento. Crear una avisa a los administradores, y el soporte de DOVA no puede crearlas.
- Registro de 90 días por pedido (operación, resultado, demora, IP), sin los datos que viajaron. Lo que carga un sistema queda en el historial como «API: nombre».
- `Idempotency-Key` para que un reintento no guarde dos veces. Límite por clave y freno a quien prueba claves.
- Documentación en `/dova/api.html` y `openapi.json`: salen del mismo código que atiende los pedidos.
- Migración 0089: `api_claves` y `api_registros`. Pruebas: `api-publica.test.js` (39), `ui-integraciones.js` (14).

## Automatizaciones configurables (0088, 25/12/2026)

- **Nuevo:** menú «Automatizaciones» (permiso `automatizaciones.manage`: administrador y gerente; plan Completo). Reglas «cuándo → solo si → hacer»: 11 disparadores (falta, turno atendido o cancelado, paciente nuevo o que no vuelve, presupuesto sin respuesta o aceptado, cuota vencida, interesado nuevo, laboratorio atrasado, insumo en el mínimo), condiciones, días de espera, y tres acciones: crear una tarea, avisar a una persona o un rol, y mandar un correo al paciente.
- Días y horario por regla, botón «Probar» (qué habría hecho en 30 días, sin hacer nada), interruptor, cinco modelos para empezar e historial con «Reintentar».
- Seguridad de uso: solo actúa sobre lo que pasa desde que se enciende; un hecho nunca dispara dos veces; reintenta a los 5, 30 y 120 minutos; si una regla pasa de 300 acciones en 24 h se frena sola y avisa; el correo respeta a quien pidió no recibir mensajes.
- No manda WhatsApp solo: fuera de las 24 horas Meta exige plantillas aprobadas. La tarea deja el mensaje listo para hacerlo a mano.
- **Nuevo:** a quien entra por primera vez, Inicio le ofrece los recorridos de su rol.
- Migración 0088: `automatizaciones` y `automatizacion_ejecuciones`. Pruebas: `automatizaciones.test.js` (29), `ui-automatizaciones.js` (18).

## Aprender DOVA: recorridos guiados por rol (0087, 25/12/2026)

- **Nuevo:** menú «Aprender DOVA». Doce recorridos cortos sobre las pantallas de verdad; cada persona ve los que corresponden a sus permisos. Señalan el botón, explican para qué sirve y cierran con una pregunta de repaso.
- No guardan nada: mientras dura el recorrido la pantalla de atrás no se puede tocar. Solo queda anotado cuál se terminó.
- Quien administra usuarios ve qué terminó cada uno (sin medir errores ni tiempos).
- **Corregido:** un botón marcado como oculto se veía igual, porque su estilo pisaba el atributo `hidden`. Ahora vale para todo el sistema.
- Migración 0087: tabla `capacitacion_avance`. Pruebas: `capacitacion.test.js` (11) y `ui-capacitacion.js` (16; seis roles, recepción en celular).

## Centro de privacidad (0086, 25/12/2026)
- **Privacidad** (menú Administración; administrador y gerente): pedidos sobre datos personales con su plazo de 30 días (el que promete la página), aviso antes de que venza y respuesta guardada.
- **Quién abrió cada ficha:** una fila por persona y por día, con el soporte de DOVA identificado.
- **Datos de una persona:** copia en Excel legible (sin claves ni notas internas), dejar de contactar, y eliminación definitiva **solo si no hay nada que conservar**: si se atendió o pagó, DOVA explica qué impide borrarla.
- **El paciente, desde Mi cuenta → Mis datos:** apaga los mensajes y hace un pedido, y ve la respuesta.
- Interesados que no siguieron: se pueden borrar solos después de los meses que elija la clínica (de fábrica, no se borran).
- **Corregido, seguridad:** el expediente en JSON incluía la clave cifrada de la cuenta web del paciente.
- **Corregido:** los mensajes «no hay nada» de algunas tablas quedaban apretados en la primera columna.
- Pruebas: `privacidad.test.js` (21), `ui-privacidad.js` (14).

## Panel del dueño, calidad clínica y otros costos (0085, 25/12/2026)
- **Informes → Panel del dueño** (administrador y gerente): el mes hasta hoy contra el mismo tramo del anterior, agenda ocupada, metas, por odontólogo, y **qué conviene mirar** con un botón que lleva a donde se resuelve. Usa los mismos cálculos que las demás pantallas: los números coinciden.
- **Informes → Calidad clínica:** atenciones sin historia, tratamientos sin consentimiento firmado (se marcan en el catálogo), pacientes sin antecedentes, tratamientos repetidos, molestias después y controles vencidos; con los casos para completarlos y la comparación con el período anterior. Cada odontólogo ve solo lo suyo.
- **Rentabilidad → Otros costos** (opcional): por sesión, porcentaje o por mes, que se reparte según los minutos de sillón.
- **Corregido:** la rentabilidad contaba **cero insumos** en las atenciones que no vienen de un plan, aunque se descontaban del stock al atender. Ahora entran, con sus correcciones y devoluciones.
- **Corregido:** los importes de miles de millones se cortaban con puntos suspensivos en las casillas de resumen.
- Pruebas: `costos-calidad.test.js` (22), `ui-panel-dueno.js` (10).

## Interesados: quien preguntó y todavía no es paciente (0084, 25/12/2026)
- Pantalla **Interesados** (menú Movimientos): tablero por etapa (nuevo, contactado, lo está pensando, es paciente, no siguió), con su historia, quién lo sigue y qué toca hacer. El día que toca, DOVA avisa una vez.
- Las **consultas de la página web entran solas**; desde una conversación de WhatsApp se guarda con un toque. Un teléfono no se repite, y si ya es paciente lo dice.
- **Ya es paciente** crea la ficha con su teléfono y cómo llegó, o la vincula si existe.
- **De dónde vienen:** por origen, cuántos llegaron, cuántos se hicieron pacientes, en cuántos días y cuánto pagaron; y por qué no siguieron los demás.
- Permiso `interesados.manage`: administrador, gerente y recepción. Pruebas: `interesados.test.js` (23), `ui-interesados.js` (10).

## Lista de espera con criterios y cómo sigue el paciente (0082 y 0083, 25/12/2026)
- **Lista de espera:** al liberarse un turno se ofrece a quien le sirve (duración del tratamiento, día y horario que pidió) y en el orden que la clínica elige (Agenda → Lista de espera → Ajustar el orden). Cada candidato muestra por qué está ahí.
- **Corregido:** quien tomaba un turno liberado quedaba con el **motivo del paciente que había cancelado**. Ahora lleva el suyo, con su tratamiento y duración.
- **Corregido:** si el horario se ocupaba por otro lado, la oferta quedaba abierta para siempre. También una preferencia larga daba error 500, y un paciente se podía anotar dos veces para lo mismo.
- **Seguimiento → Cómo siguen los pacientes:** los días que tenga cada tratamiento (Catálogo, o «Usar los días sugeridos»), el paciente recibe un enlace y cuenta dolor, sangrado, hinchazón, fiebre. Reglas fijas y a la vista separan lo urgente; avisa al equipo, se anota qué se hizo y se cierra. Si avisa que empeoró, se reabre.
- La página del paciente dice primero qué hacer en una urgencia. DOVA ordena los llamados, no diagnostica.
- Sale solo por WhatsApp si se activa (Configuración → Mensajes automáticos; plantilla `como_seguis` en docs/WHATSAPP.md) o a mano con un toque.
- Pruebas: `lista-espera.test.js` (14), `postratamiento.test.js` (29), `ui-postratamiento.js` (11).

## Conciliación bancaria y dos fallas de seguridad corregidas (0081, 25/12/2026)
- **Finanzas → Conciliación bancaria:** se carga el extracto (Excel o CSV, como lo baja el banco), DOVA lo revisa y muestra a qué cobro o compra corresponde cada movimiento. «Coincide» solo si el importe es igual, la fecha cercana, hay un único candidato y el banco nombra al paciente. Lo dudoso se elige a mano; **nada se concilia ni se registra solo**.
- Varios cobros con tarjeta acreditados juntos se concilian con un movimiento; si no suma, pide el motivo (la comisión). Lo que entró y no estaba en DOVA se carga como cobro, también contra una cuota. Avisa los cobros que el banco no muestra y los conciliados que después se anularon.
- El mismo extracto cargado dos veces no duplica. Un cobro no sirve para dos movimientos (lo asegura la base).
- **Seguridad, grave:** en el código que activa la cuenta del paciente, los intentos fallidos no quedaban contados (el error deshacía la transacción), así que se podían probar códigos desde muchas direcciones. Ahora se anula al quinto.
- **Seguridad, media:** el ingreso tardaba distinto si el usuario existía o no, porque convivían dos costos de cifrado. Ahora hay uno solo (`utils/claves.js`) y las contraseñas viejas se refuerzan al ingresar.
- **Importar pacientes y precios:** «150000.00» se leía como 15.000.000. Corregido.
- **Celular:** en las tablas, las celdas con dos datos (nombre y aclaración, estado y detalle) ya no se reparten a lo ancho.
- Pruebas: `conciliacion.test.js` (34), `ui-conciliacion.js` (16), `seguridad/codigo-y-demora.test.js` (7). Batería de seguridad completa: 696 rutas sin anomalías; barrido de 516 vistas con los seis roles sin fallas.

## Agenda: sugerencias, huecos y posibles faltas (0080, 25/12/2026)
- **«Sugerir horarios»** en el turno nuevo: hasta 6 opciones que respetan horario, descansos, bloqueos, sillones y minutos entre pacientes, y prefieren las que completan un hueco, al profesional que ya lo atiende y la especialidad. Dice el motivo de cada una.
- **Agenda → Llenar y confirmar:** a quién conviene llamar porque podría faltar (con las razones) y los huecos de los próximos días con a quién ofrecérselos: lista de espera según su preferencia, tratamientos sin turno y controles vencidos.
- La pantalla **comprueba si las señales aciertan** en esa clínica con los últimos 90 días, y avisa si no. Los puntos de cada señal se ajustan.
- Son propuestas: ningún turno se mueve, cancela ni rechaza solo.
- Pruebas: `agenda-inteligente.test.js` (20; reserva de verdad cada horario sugerido), `ui-agenda-inteligente.js` (10).

## Bandeja de WhatsApp (0079, 25/12/2026)
- **Movimientos → WhatsApp:** los mensajes de los pacientes llegan a DOVA y se contestan desde ahí. Reconoce al paciente por su teléfono, sugiere el tema (turno, pago, urgencia…), permite asignar, dejar pendiente, cerrar, crear una tarea y ver fotos, audios y documentos.
- **Que nadie quede sin respuesta:** vista «Sin contestar», aviso a los minutos que elija la clínica y respuesta automática opcional fuera de horario (una vez por conversación; no cuenta como contestada). Si dos personas responden a la vez, avisa a la segunda.
- Un «Sí» a un recordatorio confirma el turno y no queda para contestar.
- WhatsApp solo permite escribir hasta 24 horas después del último mensaje del paciente: pasado ese plazo DOVA lo explica.
- **Privacidad:** un mensaje se muestra solo a la clínica del número que lo recibió. Con el número compartido, si no se sabe de cuál es, no se muestra a ninguna.
- **Corregido:** si Meta repetía un aviso, la respuesta se procesaba dos veces; y con dos clínicas que le escribieron al mismo teléfono, podía tomarla la equivocada.
- **Corregido:** un error interno atajado dentro de una operación podía deshacerla sin avisar. Ahora se informa y nunca queda como guardado.
- Pruebas: `bandeja.test.js` (32), `ui-bandeja.js` (11), con un Meta falso. Falta probarla con un número real.

## Compromisos de pago, qué comprar y órdenes de compra (0078, 25/12/2026)
- **Finanzas → Compromisos de pago** (también en la ficha y desde «Quién debe»): monto, fecha y responsable. DOVA calcula si cumplió con los cobros reales; si se anula un cobro, se corrige solo. Mientras está vigente no salen los avisos automáticos de deuda, se le recuerda el día anterior y se avisa al responsable si no cumple.
- **Inventario → Qué comprar:** según el uso real, los turnos agendados, los lotes que van a vencer, lo ya pedido y lo que tarda en llegar cada insumo (nuevo dato en su ficha). Explica por qué lo pide y arma una orden por proveedor.
- **Inventario → Órdenes de compra:** pide cualquiera que vea el inventario, aprueba quien tiene el permiso nuevo «Aprobar órdenes de compra» (administrador y gerente), y al recibir entra al stock con lote, vencimiento y precio. Acepta entregas en partes, faltantes y mercadería con problemas.
- Pruebas: `compromisos-ordenes.test.js` (37), `ui-compromisos-ordenes.js` (14).

## Presupuestos que el paciente elige y acepta (0077, 25/12/2026)
- **Desde su celular** (Mi pago) ve las piezas dibujadas, las imágenes que la clínica elija, cada precio, el descuento, el total y las cuotas estimadas. Marca lo que quiere hacerse y confirma con su nombre. El presupuesto queda aceptado solo por eso.
- **Opciones alternativas:** el mismo número en la columna «Opción» (por ejemplo, implante o puente). Se elige una; la primera es la recomendada.
- **Editar** un presupuesto sin responder y **historial de versiones** con lo que aceptó y lo que no. Si la clínica lo cambia mientras el paciente lo mira, tiene que revisarlo de nuevo.
- Presupuestos → «Mandar al paciente», «Aceptó una parte» y «Cuotas para el paciente».
- Corregido: el PDF del presupuesto no mostraba el descuento.
- Pruebas: `presupuesto-interactivo.test.js` (33), `ui-presupuesto-interactivo.js` (16).

## Operación confiable: despliegue separado, varios servidores y copias probadas (0076, 25/12/2026)
- **Pantallas en Netlify con el backend aparte:** se podía entrar, pero la cookie no llegaba, la renovación quedaba bloqueada (la sesión moría a los 15 minutos o al recargar) y las ventanas no abrían por `X-Frame-Options: DENY`. Ahora Netlify reenvía `/api` y `/c` al backend (un solo dominio) y solo DOVA puede abrirse dentro de DOVA. Sin `DOVA_API_URL` el build falla. Prueba: `tests/ui-netlify.js` (15).
- **Guardar una sola vez** también cuando el servidor se reinicia en el medio (cada actualización) o hay más de uno: la respuesta se anota en la base, no en la memoria.
- **Apagado ordenado:** el servidor termina lo que está guardando y los envíos en curso antes de cerrarse.
- **Procesos automáticos:** corren en un solo servidor a la vez y dejan anotado su resultado; un fallo se ve en Plataforma → Estado del sistema. WhatsApp se reintenta solo cuando es seguro que Meta no aceptó el mensaje.
- **SSL:** una base por internet ahora valida el certificado. La red interna de Render sigue cifrada como antes.
- **Copias:** cada copia se descifra y se restaura en una base descartable; días de guardado configurables; DOVA avisa si falla o si hace más de 36 horas que no hay una buena. Siguen necesitando los secretos de GitHub.
- Pruebas: `tests/confiabilidad.test.js` (21). Guía: `docs/DESPLIEGUE.md`.

## Agenda sin turnos encimados (25/12/2026)
- **Volver a confirmar un turno cancelado o ausente** ahora revisa que el horario siga libre. Antes, si otro paciente ya lo había tomado, quedaban dos en el mismo lugar.
- Un turno «Reprogramado» libera su horario en todos lados (en la agenda y en la web seguía ocupado).
- Si dos personas mueven el mismo turno a la vez, la segunda recibe un aviso para actualizar. Un paciente no puede cancelar por la web un turno que recepción acaba de marcar como atendido.
- Prueba nueva `agenda-simultanea.test.js`: recepción y pacientes reservando, moviendo, cancelando y reactivando a la vez; 19.000 operaciones sin turnos encimados.

## Lectura y campos más cómodos (25/12/2026)
- Tocar el nombre de un campo lo selecciona, en todas las pantallas (`unirEtiquetas` en `ayudantes.js`). También sirve para lectores de pantalla y gestores de contraseñas; los campos dentro de tablas toman el título de su columna.
- Agenda e Inicio: los turnos atendidos, cancelados o de más temprano se leían en gris muy claro; ahora tienen buen contraste en modo claro y oscuro. Verde de la página web apenas más oscuro.
- Revisión automática con axe (WCAG 2 A y AA) en 80 pantallas: de 335 observaciones a 6 menores.

## Deshacer sin dejar restos y caídas del servidor (25/12/2026)
- **Turno marcado «Atendido» por error:** al cambiarlo se anula su cargo (antes el paciente quedaba debiendo). Corregir el tratamiento, el odontólogo o la fecha de un turno atendido corrige también el cargo, los insumos y la comisión. Con el mes contable cerrado no se puede. La migración 0075 anula los cargos que habían quedado sueltos.
- **Caja:** un movimiento ya no puede entrar mientras se está cerrando. **Presupuestos:** no se cancelan mientras se los cobra.
- **Si el servidor o la base dejan de responder:** mensaje claro (503) en vez de «error inesperado», y la persona no sale de su sesión ni pierde lo que estaba cargando.
- Prueba nueva `cuentas-cierran.test.js`: hace cientos de operaciones al azar y a la vez, y verifica que caja, cuotas, facturas, stock y deudas coincidan. Última tanda: 10 semillas, 15.000 operaciones, sin diferencias.
- Fechas entre las 21 y las 24 h (el servidor ya está en el día siguiente): corregidos el aviso de caja abierta de otro día, la fecha de los pagos de mensualidades y el vencimiento que se manda a Pagopar.
- Otras pruebas: `cargo-atencion.test.js` (29), `ui-sin-servidor.js` (6).

## Cobros sin duplicados, planes de cuotas y clínicas grandes (25/12/2026)
- **Anular el cobro de una cuota** ahora deja la cuota pendiente. Antes seguía «Pagada»: no se reclamaba ni se podía cobrar. La migración 0074 corrige las que quedaron así.
- **Anular un plan de cuotas** (ficha → Planes de pago): con motivo; lo pagado queda, lo pendiente deja de reclamarse y se puede financiar de nuevo lo que falta. Cancelar un presupuesto anula su plan. Un presupuesto tiene un solo plan vigente. La entrega queda asociada a su presupuesto.
- **Doble toque o corte de internet al guardar:** la operación se guarda una sola vez (`utils/operacionUnica.js`). Sin conexión, el mensaje sale en español. El error de un cuadro largo siempre queda a la vista.
- **Avisos de cobro:** se miraban solo 300 pacientes con atenciones; en una clínica grande había deudores que nunca aparecían ni recibían el aviso. Ya no hay tope.
- **Velocidad**, con 91.000 turnos y 75.000 cobros: «Quién debe» de 12 s a 0,6 s, «Para contactar» de 2,2 s a 0,2 s. Las listas largas se muestran de a 100.
- **Claves propias de cada clínica:** si no se pueden leer, esa función queda sin conectar; antes pasaba a usar la cuenta de Pagopar o WhatsApp del servidor. Plataforma → Estado del sistema dice cuáles volver a cargar. Variable nueva `DOVA_CLAVE_SECRETOS`.
- **Archivos para Excel:** un texto que parece fórmula sale como texto.
- Copia de seguridad restaurada y base nueva desde cero: probadas (`docs/COPIAS.md`).
- Pruebas: `simultaneos.test.js` (26), `listas-largas.test.js` (9), `claves-cifradas.test.js` (10), `ui-plan-pago.js` (20).

## Pruebas al día y barrido de pantallas (25/12/2026)
- `tests/ui-barrido.js` (nueva): abre todas las secciones con los seis roles, en notebook y celular. Primera corrida: 482 vistas, 0 fallas.
- Volvieron a pasar completas las pruebas de recordatorios, resumen e indicaciones, avisos de cobro, mensajes y Mi día. Las fallas eran de las pruebas (usaban la cuenta técnica de DOVA como clínica, buscaban la marca vieja de Inicio o necesitaban archivos de afuera), no del sistema.
- Las que mandan mensajes automáticos dependen de la hora: DOVA no manda nada después de las 21 h.

## Enlace de la clínica con su nombre y manuales al día (24/12/2026)
- Al compartir la página de una clínica (`/c/<código>/`), la vista previa y los buscadores muestran el nombre y el eslogan de esa clínica (`modules/web/web.compartir.js`). Las páginas de una persona (mi turno, mi pago, mi cuenta…) llevan `noindex`. Un código que no existe responde 404.
- Manuales por rol regenerados con las pantallas nuevas.
- Batería de seguridad repetida: ver `SECURITY-TESTS.md`.
- `tests/ui-ayuda-usuarios.js` repone la contraseña que cambia: antes solo pasaba la primera vez.
- Pruebas: `tests/web-clinicas.test.js` (28).

## Página propia para cada clínica y primer día (24/12/2026)
- **Cada clínica tiene su página web y su portal** en `/c/<código>/`. Antes una instalación atendía una sola: con dos clínicas, los datos para transferir, el QR de pago, el correo de «Recibimos tu pago» y la reserva de controles salían de la primera. Ahora todo sale de la clínica del paciente, y una cuenta de una clínica no sirve en otra.
- Los mensajes a pacientes (turno, pago, control, encuesta, indicaciones) llevan la dirección de su clínica. `/web/` sin código solo funciona si hay una única clínica o `WEB_CLINICA_ID`.
- **Cuadros:** en computadora no tenían límite de alto y en una notebook «Guardar» podía quedar fuera de la vista. Ahora se desplaza el contenido y los botones quedan siempre visibles; con muchas acciones (detalle del turno) pasan a dos renglones.
- **Alta de una clínica:** código y mensualidad se completan solos, se elige la prueba sin costo (2 meses por defecto) y se copian el enlace, el usuario y la clave.
- **Tratamientos → Lista sugerida:** 38 tratamientos comunes; se escribe el precio de los que hacen y se cargan juntos.
- **Cobros:** al registrar un cobro se propone lo que el paciente debe hoy.
- Nuevo usuario: el rol ya no viene elegido en «Administrador». Colores de la agenda: violeta, fucsia, naranja y marrón muestran su color (los cuatro salían grises o verdes). Facturación → Configuración empieza por los datos del consultorio. Puesta en marcha suma «Página web y horario de reservas».
- Página de DOVA: el plan Completo dice «Recomendado» (todavía no hay clínicas que lo hayan elegido) y se aclara qué necesita el WhatsApp automático.
- Pruebas: `tests/web-clinicas.test.js` (25), `tests/ui-web-clinicas.js` (23), `tests/ui-primer-dia.js` (20). Se actualizaron cuatro pruebas viejas.

## Página de DOVA al día (24/12/2026)
- Capturas nuevas con el diseño actual (Inicio, Agenda, Pacientes en modo oscuro, celular y página de turnos).
- Se quitó la promesa de copias de seguridad diarias de la página y del aviso para pacientes: todavía no están activadas. En la política de privacidad y los términos rige desde que la clínica trabaja con datos reales. Al activar las copias (`docs/PASOS-PENDIENTES.md`, paso 1) se puede volver a poner.

## Manuales por rol (24/12/2026)
- Seis manuales en PDF con capturas reales: Administrador, Gerente, Odontólogo, Recepción, Asistente y Soporte técnico. Se descargan en Configuración → Manuales, con el propio primero. Reemplazan a las tres guías de una página, que habían quedado viejas.
- Ayuda técnica: ahora se abre cada pedido para ver la descripción, tomarlo, responder y cambiar su estado (el servidor ya lo permitía, faltaba la pantalla). Los avisos abren el pedido directo.
- Usuarios: «Nueva contraseña» para quien la olvidó. Es temporal, se cambia al entrar y cierra las sesiones abiertas. El gerente no puede hacerlo con un administrador.
- Servidor: un pedido de ayuda solo se asigna a alguien activo de la misma clínica.
- Facturación: se corrigió el aviso que decía que DOVA no estaba integrado con la SET.
- Prueba: `tests/ui-ayuda-usuarios.js` (13).

## Rol Gerente y nota de crédito electrónica (24/12/2026)
- **Rol Gerente**, en todas las clínicas: gestiona todo en su clínica (agenda, pacientes, caja, finanzas, facturación, inventario, usuarios y configuración). Si además es odontólogo, se lo vincula y en Inicio elige entre «La clínica» y «Mi día». No ve el panel de DOVA ni otras clínicas, y no puede modificar ni crear administradores.
- **Nota de crédito electrónica** sobre facturas aprobadas por el SIFEN: total o parcial, con su PDF, reintento sin conexión y anulación automática si la rechazan. Sirve también pasadas las 48 h.
- Pruebas: `gerente` (32/32), `ui-gerente` (17/17), `sifen` (45/45), `ui-sifen` (16/16).

## Precios de a muchos, pasar turnos y factura electrónica (24/12/2026)
- **Actualizar precios** (Catálogo → Tratamientos y precios, y cada lista de precios): porcentaje o monto, redondeo, por categoría. Muestra el antes y el después y se pueden destildar tratamientos. Se aplica ahora o desde una fecha (se aplica solo ese día). «Historial de precios» permite deshacer, respetando lo que alguien cambió después. Lo ya presupuestado no cambia.
- **Pasar turnos** (Catálogo → Odontólogos): pasa los turnos pendientes de un odontólogo a quien esté libre a esa misma hora. Primero propone a quien ya atendió al paciente; si no, a uno de la misma especialidad. Los que no tienen lugar quedan para reprogramar. Opcionalmente pasa también sus pacientes en curso. Da el aviso de WhatsApp para cada paciente y, si no le quedan turnos, permite desactivarlo. Ya no se puede desactivar a un odontólogo con turnos por delante sin pasarlos.
- **Factura electrónica (SIFEN)** por clínica (Facturación → Configuración):
  - datos del emisor, CSC y certificado (cifrados), probar conexión y activar;
  - cada factura se firma, lleva QR y se manda al SIFEN; si se rechaza, se corrige y se reenvía; si no hay conexión, se reintenta sola;
  - anular cancela (48 h) o inutiliza el número;
  - el PDF y el ticket son el KuDE.
  
  Probado contra un SIFEN falso. Falta la prueba con la DNIT real (`docs/SIFEN.md`). La política de privacidad y el contrato aclaran el envío de datos a la DNIT.
- Pruebas: `precios-masivos` (23/23), `ui-precios-masivos` (13/13), `pasar-turnos` (21/21), `ui-pasar-turnos` (14/14), `sifen` (37/37), `ui-sifen` (16/16). Barrido de permisos de las 655 rutas: sin anomalías nuevas.

## Controles periódicos y comisiones listos desde el primer día (23/12/2026)
- Al crear o importar un tratamiento, DOVA le sugiere el control por el nombre: limpieza → control y limpieza; flúor; sellantes; endodoncia; implante; corona, prótesis o carilla; retiro de brackets → contención; raspaje → mantenimiento periodontal. Si la clínica elige otro control o «ninguno», se respeta y no se vuelve a sugerir.
- La migración 0070 hace lo mismo con los tratamientos que nunca tuvieron control.
- Seguimiento → Controles periódicos: «Programar controles de atenciones anteriores». Muestra cuántos se van a programar y desde la última atención de cada paciente. No duplica.
- Odontólogo (Catálogo): campo opcional «% de comisión general», que crea o actualiza su regla general. DOVA no pone porcentajes por defecto.
- Finanzas → Comisiones avisa qué odontólogos no tienen regla (sus comisiones salen en 0). La puesta en marcha suma «Controles periódicos» y «Comisiones» (opcional).
- Las clínicas ficticias y de demostración traen comisiones de ejemplo y sus controles ya programados.
- Con el año simulado: 491 controles para 273 pacientes, en menos de 2 segundos.
- Dependencias: aparecieron avisos nuevos de seguridad en `unzipper` (lo usa exceljs), `glob` (node-pg-migrate) y otras. Se corrigieron con sobrescrituras en `package.json` y el lockfile regenerado: `npm audit` vuelve a dar 0.
- Pruebas: `tests/controles-comisiones.test.js` (22/22), `tests/ui-controles-comisiones.js` (escritorio claro y celular oscuro). `kits-turno` y la nueva ya se pueden repetir el mismo día.

## El inventario baja con la atención por turnos (23/12/2026)
- Al marcar un turno como «atendido», DOVA descuenta el kit de su tratamiento y el nuevo **kit base**: lo que se usa con cada paciente, como guantes, barbijo, babero y eyector. Una sola vez por turno; si se deshace el «atendido», los insumos vuelven al stock.
- Si ese día ya se registró una sesión de un plan con el mismo tratamiento, el kit no se descuenta dos veces.
- En el detalle del turno atendido: «Insumos usados» con «Corregir» para poner lo que se usó de verdad. La diferencia se descuenta o vuelve, y queda registrada.
- Falta de stock: la atención se registra igual, nunca queda en negativo y se avisa a los administradores (un aviso por insumo cada 10 minutos, no uno por turno).
- Inventario:
  - en «Kits por tratamiento», el kit base, «Cargar kits sugeridos» (crea los insumos básicos con stock 0 y arma los kits de los tratamientos comunes que no tienen, sin pisar lo armado) y cuántos tratamientos no tienen kit;
  - nueva pestaña «Consumo»: uso por mes y para cuántos días alcanza cada insumo.
- Las clínicas ficticias se crean con los kits sugeridos y stock inicial.
- Simulación del año: 3.729 atenciones descontaron insumos (16.308 movimientos), 0 stock negativo, 0 descuentos dobles y el stock coincide con los lotes en todos los insumos.
- Migración 0069. Pruebas: kits-turno 19/19, cargo-atencion 23/23, demo 33/33, ui-kits 7/7, ui-mecanico 40/40.

## «Quién debe» separa lo vencido de las cuotas que todavía no vencen (23/12/2026)
- Un presupuesto financiado ya no cuenta como deuda entera desde el día en que se aceptó. La entrega vence el día del plan y cada cuota en su fecha. Lo que todavía no vence aparece aparte, como «A vencer».
- «Quién debe» muestra «Vencido para cobrar», los tramos de atraso y «Cuotas a vencer». Por defecto lista solo a quien tiene algo vencido; hay un botón para ver también a los que están al día. El WhatsApp de cobro usa el monto vencido.
- Ficha del paciente: el saldo pendiente aclara cuánto está vencido y cuánto son cuotas futuras. En Cuenta corriente: «Vencido», «A vencer» y el próximo vencimiento.
- Al financiar un presupuesto se puede cobrar la entrega en el momento, con su medio de pago. Si no se cobra, queda vencida en «Quién debe» desde ese día.
- Corregido: el cuadro de financiar decía «Vence la primera cuota», pero la primera vencía un mes después de esa fecha. Ahora dice «Fecha de inicio (la primera cuota vence un mes después)».
- En la simulación del año: lo vencido bajó de 462 a 278 millones; 185 millones pasaron a «a vencer».
- Pruebas: deuda-vencimientos 11/11, cargo-atencion 23/23, importar-saldos 21/21, cobranza-atenciones 18/18.

## Editar cada clínica desde el panel: datos, logo e integraciones (23/12/2026)
- En la ficha de cada clínica del panel: «Editar configuración», con tres pestañas:
  - Datos y colores: nombre, RUC, dirección, teléfonos, correo, web, redes, horario, moneda y colores (opcional: copiarlos a su página web).
  - Logo: subir, cambiar o quitar (el de los comprobantes y la página web).
  - Integraciones: WhatsApp Business y Pagopar propios de esa clínica, con «Probar conexión» para WhatsApp. Si no tiene propios, usa los del servidor de DOVA.
- Los tokens y claves privadas se guardan cifrados y nunca se vuelven a mostrar (solo los últimos 4 caracteres). Todo queda en la auditoría de la clínica, sin los secretos.
- Recordatorios, avisos de cobro, mensajes automáticos, resumen del día y cobro online usan ahora las credenciales de cada clínica.
- Migración 0068. Pruebas: configuracion-clinicas 23/23, cobro-online 33/33, cobranza-atenciones 18/18; en recordatorios, cobranza, mensajes y resumen solo fallan los casos que dependen de usuarios de prueba o del correo que no están en esta base local.

## Clínicas ficticias para mostrar DOVA (23/12/2026)
- Plataforma → Clínicas → «Clínicas ficticias»: crea 6 clínicas inventadas y completas (Asunción, Ciudad del Este, Encarnación, Luque, Fernando de la Mora y Lambaré), de 1 a 4 odontólogos y de 26 a 60 pacientes cada una, con agenda de las últimas 6 semanas y las próximas 2, cobros, cuotas, presupuestos, odontogramas, historia clínica, inventario y caja.
- En el panel figuran como clientes con distintos planes y estados (al día, con deuda, en prueba) y la etiqueta «Ficticia». Se puede entrar a cada una para mostrarla por dentro.
- Teléfonos 0900 y correos .invalid: nunca se manda ningún mensaje.
- El permiso de soporte ahora muestra el año cuando no es el actual.
- Pruebas: demo 33/33, ui-demo 21/21, ui-plataforma 15/15, ui-soporte 16/16.

## DOVA deja de figurar como clínica (23/12/2026)
- La cuenta del dueño de DOVA ya no aparece como una clínica más en el panel: sale de la lista, del resumen y de los cobros, y no se puede abrir, suspender, cargarle datos de ejemplo ni entrar a ella. Se quitó «Tu clínica» de la columna Acceso.
- No se borró nada: sus datos quedan guardados en la base (migración 0067, `clinicas.es_plataforma`).
- Pruebas: plataforma 37/37, plataforma-clientes 29/29, soporte 28/28, demo 27/27, ui-plataforma 15/15, ui-soporte 16/16, ui-demo 21/21, ui-ventanas 50/50.

## Panel de DOVA: barra lateral en verde (23/12/2026)
- En Plataforma, la barra lateral (Resumen, Clínicas, Cobros del mes, Estado del sistema) va en verde DOVA con texto blanco y ocupa todo el alto, para separarla del contenido. Solo en pantallas anchas; en celular siguen las pestañas de siempre.

## El dueño entra siempre al panel, solo (23/12/2026)
- Si antes había entrado a su clínica, al salir y volver a entrar seguía apareciendo la clínica junto al panel (se recordaba el modo y las ventanas abiertas de la sesión anterior).
- Ahora cada ingreso arranca limpio: el panel ocupa toda la pantalla, sin el inicio de la clínica de fondo ni ventanas viejas. Lo mismo al recargar.
- Pruebas: ui-soporte 16/16, ui-ventanas 50/50, ui-plataforma 15/15.

## Panel del dueño y acceso de soporte a las clínicas (23/12/2026)
- Al entrar, el dueño de DOVA ve solo el panel de administración (sin menú ni escritorio de la clínica).
- En la ficha de cada clínica: «Ingresar a la clínica». Solo funciona si la clínica habilitó el acceso en Configuración → Acceso de soporte (de 1 hora a 3 días; lo puede quitar cuando quiera y corta al instante).
- Adentro aparece una barra «Estás en … como soporte» con «Volver al panel». Cada ingreso queda en la auditoría de las dos clínicas y los administradores de la clínica reciben un aviso.
- La lista de clínicas muestra la columna «Acceso» (Tu clínica / Habilitado / Sin permiso).
- Política de privacidad y contrato actualizados. Migración 0066. Pruebas nuevas: `soporte.test.js` (28/28) y `ui-soporte.js` (16/16, escritorio y celular); ui-ventanas, ui-plataforma, ui-demo, ui-mecanico y ui-accesos-mecanico en verde.

## 1. Operación diaria desde la pantalla (error 1 — crítico)

Antes el backend ya permitía todo, pero la interfaz no tenía los formularios. Ahora (`frontend/shared/ext/ext-operativo.js`, en los 3 diseños):

| Dónde | Qué se puede hacer |
|---|---|
| **Agenda** | Ver cualquier día o 7 días, filtrar por odontólogo, **dar turno** (buscador de pacientes, tratamiento con duración sugerida, sillón), **reprogramar**, **confirmar**, **atendido**, **no asistió**, **cancelar**, ver el contexto clínico. Si el horario está bloqueado, pregunta si se reserva igual (urgencias). |
| **Agenda → Lista de espera** | Agregar pacientes con prioridad y preferencias, marcar contactado, **"Dar turno"** (reserva y marca asignado). |
| **Caja** (menú nuevo) | Abrir con el efectivo inicial, ingresos/egresos, ver efectivo esperado y otros medios por separado, **cerrar con el conteo** (muestra en vivo si cuadra, sobra o falta), historial de cierres. |
| **Ficha → Administrativo** | **Cobros**: registrar (aplicando a una cuota o no), recibo PDF, anular. **Presupuestos**: crear con varios ítems y total en vivo, enviar / aceptar / rechazar, PDF, **financiar en cuotas**. **Planes de pago**: cuotas con estado y **cobrar cuota**. |
| **Ficha → Agenda** | Próximos turnos e historial del paciente; dar turno con el paciente ya elegido; reprogramar y cancelar. |
| **Ficha → Documentación** | **Consentimientos**: crear desde plantilla, **firmar en pantalla** (dedo o mouse; paciente y profesional), PDF, anular. |
| **Inventario** | Buscar, **nuevo insumo**, **movimientos** (entrada, salida, pérdida, vencimiento, ajuste), historial, **registrar compra** (suma stock), proveedores. |
| **Tratamientos** (menú nuevo, admin) | **Tratamientos y precios** (con duración y control periódico) y **odontólogos**. |

Además: abrir un modal en una sección sin contenedor propio (Operaciones, Seguimiento…) **borraba toda la página**; corregido.

## 2. Operaciones simultáneas (errores 2, 3 y 5 — crítico/alto)

Antes, "verificar y después guardar" eran dos pasos separados: si dos personas hacían lo mismo al mismo tiempo, las dos pasaban. Ahora esas operaciones corren en una transacción con candado (`conCandado` en `backend/src/config/db.js`): el segundo pedido espera al primero y ve lo que guardó; si algo falla, se deshace todo.

| Operación | Ahora |
|---|---|
| Dos reservas del mismo horario / odontólogo (o al reprogramar) | Entra una; las demás reciben el aviso |
| Mismo sillón dos veces | Aviso |
| "Pasa al sillón" con un sillón en uso | Aviso con el turno y paciente que lo ocupa |
| Paquete estéril usado en dos pacientes | El segundo recibe aviso |
| Doble "entrada" de fichaje, liquidación de comisiones o alergia duplicada | Se registra una |
| Dos salidas de stock que superan lo disponible | La segunda recibe aviso; el stock nunca queda negativo |
| Alta simultánea del mismo paciente (misma cédula) | Se registra uno |
| Cobro que llega justo mientras se abre la caja | Entra una sola vez (además, índice único en la base) |

## 3. Permisos por defecto (error 4 — alto)

**Recepción** y **Odontólogo** ahora pueden presupuestar (`presupuestos.manage`) y financiar (`planes_pago.manage`); recepción además ve el catálogo de tratamientos (`tratamientos.view`) para dar turnos y presupuestar. Se otorgan solos en el próximo deploy, una sola vez (si el administrador después se los quita, no vuelven).

## 4. Caja (errores 6 y 7 — alto/medio)

- El **efectivo esperado** al cerrar es: inicial + cobros en efectivo − egresos en efectivo. Tarjeta, transferencia y QR se muestran aparte ("otros medios"): ya no impiden cuadrar.
- Cobro con la caja cerrada: la pantalla lo avisa, la caja cerrada lista esos cobros, y **al abrir la caja se suman automáticamente** (quedan marcados "cobrado antes de abrir la caja").

## 5. Recalls (errores 5 y 8 del informe — medio)

- Un plan que termina con su **última sesión** ahora agenda el recall (antes solo al "completar" a mano, que la pantalla nunca usaba).
- Se respeta el **intervalo propio del paciente** al volver a dispararse (ej. flúor cada 4 meses). La migración `0022` corrige las fechas que habían quedado mal, sin tocar las ajustadas a mano.

## 6. Esterilización (error 12 — medio)

Los paquetes con fecha vencida pasan solos a **"vencido"** (no se pueden usar); la alerta "por vencer" cuenta solo los que vencen en 0–3 días y aparte avisa cuántos hay vencidos para reprocesar.

## 7. Seguridad (error 11 — medio)

- **Freno a la fuerza bruta**: 5 intentos fallidos de un usuario (o 30 desde una misma IP) bloquean el ingreso 15 minutos; avisa cuántos intentos quedan.
- **admin/admin**: mientras la contraseña del admin siga siendo "admin", DOVA **obliga a cambiarla** al ingresar. En una instalación nueva se puede definir `ADMIN_PASSWORD` en las variables de entorno.
- **Cambiar mi contraseña** en Configuración → Seguridad (cualquier usuario).
- Un usuario **desactivado pierde el acceso al instante**, y los cambios de permisos se aplican sin volver a iniciar sesión.

## 8. Validaciones (error 10 — bajo)

Se rechazan: turnos de menos de 5 o más de 480 minutos, hora o fecha inválida; piezas fuera de la numeración FDI (11–48, 51–85); fecha de nacimiento futura o anterior a 1900; movimientos de stock de cantidad 0 (salvo "ajuste").

---

## Cómo se probó

| Prueba | Resultado |
|---|---|
| Carreras: 10 repeticiones de cada operación simultánea | 0 duplicados |
| Correcciones de caja, recalls, esterilización, seguridad y validaciones (API) | 20/20 |
| Recorrido en el navegador de todas las pantallas nuevas (recepción, odontólogo y admin, los 3 diseños, celular) | 34/34 |
| Recorrido de todas las secciones con un año de datos (5 roles × 3 diseños) | 173/173 |
| Pruebas previas de la API | 125/125 |
| Errores del servidor (500) en todas las corridas | 0 |

Los datos que ya quedaron mal **antes** de esta versión (turnos superpuestos, cierres de caja viejos, stock negativo de pruebas) no se tocan: son historia. Desde esta versión no se pueden volver a generar.

---

## Listo para Render

- Un solo servicio sirve la API y las pantallas (misma dirección, sin Netlify ni CORS que configurar).
- `render.yaml` con planes pagos mínimos, región Virginia, base sin acceso desde internet y disco persistente para fotos/estudios/adjuntos (`UPLOADS_DIR`).
- Migraciones y seed en `preDeployCommand` (antes de cada puesta en marcha).
- La base trabaja en hora de Paraguay (`DOVA_TZ`): "hoy" es el día local también después de las 21 h.
- Cabeceras de seguridad (CSP) ajustadas a las pantallas de DOVA; `.gitignore` para no subir `node_modules`, `.env` ni archivos de pacientes.
- Probado sirviendo todo desde el mismo servidor: 34/34 pantallas nuevas y 173/173 secciones con un año de datos.

---

## Nombres simples en pantalla

Para que cualquier persona de la clínica entienda el sistema sin haber participado en su desarrollo, se reemplazaron términos técnicos o en inglés:

| Antes | Ahora |
|---|---|
| Panel | Inicio |
| Operaciones | Clínica |
| Indicadores / KPIs | Estadísticas |
| Auditoría | Historial de cambios |
| Catálogo | Tratamientos |
| Soporte / Helpdesk / tickets | Ayuda técnica / pedidos de ayuda |
| Recall | Control periódico |
| Controles (post-tratamiento) | Controles después de un tratamiento |
| Reactivación | Pacientes que no volvieron |
| Comunicaciones | Llamadas y mensajes |
| Fichaje | Asistencia del personal |
| NPS | Satisfacción de pacientes |
| Producción | Trabajos realizados (Gs.) |
| Liquidar comisión | Registrar pago de comisión |
| Antigüedad de deuda | Quién debe y desde cuándo |
| Cierre contable | Cerrar meses |
| Ficha: Administrativo / Cuenta / Documentación / Seguimiento | Pagos y presupuestos / Estado de cuenta / Consentimientos / Controles y contactos |
| Debe / Haber | Cargos / Pagos |
| Exportar CSV | Descargar lista (Excel) |
| Rol "Helpdesk" | Soporte técnico |

También se corrigieron palabras que aparecían sin tilde (No asistio, Odontologos, Esterilizacion…). Los términos clínicos que usa el odontólogo (periodontograma, endodoncia, BOP…) se mantienen.

## Facturación (migración 0023)

Módulo nuevo en el menú **Facturación** y en la ficha del paciente (pestaña *Pagos y presupuestos* → *Facturas*).

- **Qué emite:** un *comprobante interno* (no fiscal). Lo dice en pantalla, en el PDF y en Configuración. El timbrado se guarda para una futura integración con la SET, pero no se imprime.
- **Pago, factura y caja son cosas distintas:**
  - Un **cobro** mueve la caja una sola vez.
  - La **factura** documenta uno o varios cobros. Vincular un cobro no vuelve a sumar plata a la caja.
  - "Cobrar ahora" registra un único cobro.
- **Número:** lo asigna el servidor, con bloqueo para que nunca se repita (probado con 12 emisiones simultáneas). El formato es 001-001-0000001 y se configura en Configuración.
- **Totales:** el servidor calcula subtotal, descuentos, exentas, gravadas e IVA 5/10 incluido. Ignora cualquier total que mande el navegador.
- **Estados:** *Pagada* (cobrado ≥ total), *Pendiente* o *Anulada*.
  - **Anular:** pide motivo y guarda usuario y fecha. Nunca se borra. Libera los cobros para refacturarlos y no toca la caja.
  - **Notas de crédito internas:** reducen el saldo.
- **Generar factura:**
  - Desde un **cobro**, en la ficha: si ya tiene factura, muestra "Factura generada N.º".
  - Desde un **presupuesto** aceptado: muestra pagado, pendiente, facturado y sus facturas.
  - Desde un **paciente**: hereda los datos, el tratamiento, el método de pago y el odontólogo.
- **PDF:** Ver, Descargar e Imprimir, con logo, datos de la clínica, el monto en letras, la marca "ANULADA" y el número de página.
- **Permisos** (servidor y pantalla), que se pueden asignar a roles personalizados:
  - facturacion.ver
  - facturacion.ver_propias (el odontólogo ve solo sus pacientes)
  - facturacion.crear
  - facturacion.editar (solo los datos del cliente)
  - facturacion.anular
  - facturacion.descargar
  - facturacion.imprimir
  - facturacion.configurar
  - facturacion.ver_reportes
- **Reportes:**
  - Períodos: Hoy, Ayer, Últimos 7 días, Este mes, Mes anterior, Este año y Personalizado.
  - Agrupado por día, mes, odontólogo, tratamiento, paciente, método o estado.
  - Exporta a CSV/Excel y PDF.
- **Métodos de pago configurables:** los usan también Cobros y Caja.
- **Búsqueda global** encuentra facturas por número, paciente, C.I. o RUC.
- **En el celular:** tarjetas en vez de tabla, filtros plegables y el formulario de conceptos en tarjetas.
- **Pruebas:**
  - 63 de API (`fact-api.js`): numeración concurrente, caja sin duplicar, permisos, PDF y reportes.
  - 56 de pantalla (`ui-facturacion.js`): admin en la compu, recepción en el celular, odontólogo y asistente.

## Factura al registrar cualquier ingreso + impresión directa (migración 0024)

- **Registrar cobro** (en la ficha, también al cobrar cuotas): trae las casillas **"Generar factura"** e **"Imprimir al terminar"**, y los campos opcionales RUC y razón social, que se guardan en la ficha. Se cobra y se factura en un solo paso.
- **Caja → + Ingreso:** lo mismo para ingresos sin paciente (por ejemplo, una venta de mostrador). El cliente queda como "Consumidor final" o con el nombre y RUC que se carguen.
- **Caja del día:** cada ingreso muestra su factura con un botón **Imprimir**, o **Generar factura** si todavía no tiene.
- **Ficha → Cobros:** "Generar factura" ahora la emite en un paso (heredando el cobro) y la imprime. Cada cobro facturado tiene su botón **Imprimir**.
- **Nueva factura:** casilla "Imprimir al emitir".
- **Imprimir directo:**
  - En la compu se abre el cuadro de impresión sin salir de la pantalla.
  - En el celular aparece un botón "Imprimir", porque el navegador exige un toque para abrir el PDF.
  - Para imprimir sin el cuadro de diálogo, abrir Chrome de recepción con `--kiosk-printing`.
- **Configuración → Facturación → "Al registrar un cobro o ingreso":**
  - Generar factura por defecto (sí/no).
  - Imprimir automáticamente (sí/no).
  - Formato: **hoja A4** o **ticket de 80 mm** para impresora térmica.
- **Nunca duplica:** un cobro o ingreso con factura vigente devuelve la misma factura. Facturar no mueve la caja. Si se anula, el ingreso queda libre para volver a facturarse.
- **Corrección de seguridad (CSP):** permite el PDF en un marco oculto. Antes, "Imprimir" quedaba bloqueado por la política de seguridad del sitio.
- **Pruebas:**
  - API: 21 de ingresos y 63 de facturación.
  - Pantalla: 68 de facturación, más operativo, calendario, PWA y la simulación de un año, todo OK.

## Menú agrupado (más simple)

Arriba ahora se ven solo tres botones. Cada uno despliega sus opciones, y solo aparecen las que el usuario tiene permitidas. No se eliminó ninguna sección.

| Grupo | Opciones |
|---|---|
| **Movimientos** | Inicio · Agenda · Caja · Facturación · Seguimiento · Clínica |
| **Reportes** | Pacientes · Inventario · Tratamientos · Estadísticas · Finanzas · Reportes generales |
| **Administración** | Configuración · Usuarios · Historial de cambios · Ayuda técnica |

- **En la compu:** al tocar un grupo se abre el desplegable. Se cierra al elegir una opción, al tocar afuera o con Esc. El grupo donde estás queda resaltado.
- **En el celular:** dentro del menú ☰, cada grupo se abre como acordeón.
- **Tocar "DOVA"** (arriba a la izquierda) lleva al Inicio.
- **Los grupos sin opciones permitidas no se muestran.**

## Página web de la clínica conectada a DOVA (migración 0025)

La página pública está en **/web/** (por ejemplo, https://dova.onrender.com/web/). Si se define `WEB_EN_INICIO=true`, la dirección principal también abre la página.

**Qué puede hacer el paciente (sin crear cuenta):**
- **Ver horarios libres en vivo** en la portada y tocar uno para reservarlo.
- **Reservar un turno en 4 pasos:** qué necesita → con quién (o "cualquier profesional") → día y hora → sus datos.
- **Usar el enlace privado "Mi turno":** ver, confirmar asistencia o cancelar. Cancelar solo se puede hasta X horas antes. El enlace queda guardado en "Mis turnos" del mismo celular.
- **Completar su ficha antes de la primera visita:** datos y un cuestionario corto de salud.
- **Mandar una consulta.**
- Ver tratamientos, equipo (con el color de la agenda), horarios, contacto y mapa.

**En DOVA:**
- **Movimientos → Página web → "Lo que llegó":** turnos, fichas y consultas, con aviso en las notificaciones. Cada uno se marca como atendido o se descarta.
- **Si alguien ya era paciente,** sus datos nunca se pisan. Recepción elige cuáles pasar a la ficha con "Pasar datos a la ficha".
- **"Configurar la página"** (solo admin):
  - Activar o pausar las reservas.
  - Horario de atención por día (con mañana y tarde).
  - Cada cuántos minutos, cuántos días hacia adelante, anticipación mínima, hasta cuándo se puede cancelar y tope de turnos por persona.
  - Qué tratamientos y profesionales se ofrecen, y si se muestran los precios.
  - Textos, contacto y mapa de Google.
- **En la agenda,** los turnos reservados por la web llevan la marca "web".
- **Permisos:**
  - `web.ver`: recepción y admin.
  - `web.configurar`: admin.

**Seguridad:**
- **Datos de pacientes:** la web solo muestra horarios libres y los datos que la propia persona cargó.
- **Reservas:**
  - Se respetan los turnos ya dados, los bloqueos de agenda y los días cerrados.
  - Se usa el mismo candado que la agenda: probado con 8 reservas simultáneas del mismo horario, entra 1.
- **Enlace privado:** el código es aleatorio y en la base solo se guarda su huella.
- **Freno anti-abuso:** límite de intentos por conexión, campo trampa para robots y tope de turnos web por persona.

**Pruebas:** `web-api.js` 51/51 y `ui-web.js` 45/45 (celular y compu, recepción y admin).

### Página web en varias páginas

La web ya no está toda en una sola página. Cada sección tiene la suya, con el mismo menú arriba (en el celular, con el botón "Menú") y el mismo pie:

| Página | Qué tiene |
|---|---|
| `index.html` (Inicio) | Lema, horarios libres en vivo, horario de hoy y accesos a las demás páginas |
| `reservar.html` | Reserva en 4 pasos. Puede llegar ya elegido el tratamiento (`?t=`), el profesional (`?o=`) o el día y la hora (`?f=&h=`) |
| `tratamientos.html` | Lista por categoría, con "Reservar" en cada tratamiento |
| `equipo.html` | Profesionales, con "Reservar con…" |
| `primera-visita.html` | Ficha y cuestionario de salud |
| `contacto.html` | Horarios, datos, mapa y formulario de consulta |
| `mi-turno.html` | "Mis turnos" y el turno del enlace privado (`#t=`) |

- **Enlaces viejos:** los del tipo `/web/#turno=…` redirigen solos a `mi-turno.html`.
- **Cómo se generan:** las páginas salen de un mismo molde, así el encabezado y el pie son idénticos en todas.
- **Pruebas:** `ui-web.js` 60/60.

## Cuenta del paciente y pagos online (migración 0026)

**En la página web:**
- **"Ingresar" / "Mi cuenta"** (en el menú). El paciente entra con su **cédula o email** y su **contraseña**.
  - **Crear la cuenta / Olvidé la contraseña:** escribe su cédula y recibe un **código de 6 números al email que la clínica tiene en su ficha** (no a uno que escriba él). Con el código elige su contraseña.
  - **Protecciones:**
    - Si la cédula no existe, el mensaje es el mismo, así no se puede averiguar quién es paciente.
    - El código vence en 15 minutos y admite 5 intentos.
    - Se manda un máximo de 3 códigos por hora.
    - La cuenta se bloquea 15 minutos después de 5 contraseñas incorrectas.
    - Cambiar la contraseña cierra las demás sesiones.
  - **Pacientes que se registraron solos desde la web:** no pueden crear la cuenta hasta que recepción **verifique su identidad** (botón "Verificar identidad" en Página web → Lo que llegó). Así nadie abre una cuenta con una cédula ajena.
- **Mi cuenta:**
  - **Turnos:** próximos (confirmar y cancelar) y anteriores. Reservar con sesión no pide datos.
  - **Pagos:**
    - Cuotas y saldos pendientes. Los presupuestos financiados se pagan por cuota.
    - Para pagar ve los **datos del banco y el QR**, paga por transferencia o QR y **sube el comprobante** (foto o PDF, hasta 5 MB; se revisa el contenido real del archivo).
    - Ve si su pago está en revisión, confirmado o rechazado (con el motivo).
  - **Comprobantes:** descarga de recibos y facturas en PDF.
  - **Mis datos** y cambio de contraseña.

**En DOVA (Movimientos → Página web):**
- **"Pagos para revisar":** ver el comprobante, y **Aprobar** o **Rechazar** con motivo.
  - Al aprobar se registra el cobro (y la cuota queda pagada), entra **una sola vez** a la caja y, si se marca, se genera la factura.
  - El paciente recibe un email en los dos casos.
  - Informar un pago **no** toca la caja: recién cuenta cuando recepción lo aprueba.
- **Configurar la página:**
  - Activar las cuentas y los pagos online.
  - Datos del banco (banco, titular, cuenta, RUC, alias, instrucciones) e imagen del QR.
  - Ver si el email está configurado y mandar un email de prueba.
- **Permisos:**
  - Revisar pagos: `web.ver` + `pagos.create`.
  - Verificar identidad: `pacientes.edit`.
  - Banco, QR y email: `web.configurar`.

**Seguridad:**
- La sesión del paciente usa una clave distinta a la de DOVA: **un paciente no puede entrar al sistema de la clínica** (probado).
- Cada pedido filtra por su paciente: no puede ver ni tocar turnos, cuotas, recibos ni facturas de otro (probado).

**Falta configurar en Render:** las variables SMTP del email (ver README).

**Pruebas:** `portal-api.js` 57/57 y `ui-portal.js` 52/52 (celular y compu).

### Correcciones encontradas en la regresión
- **App instalada sin internet:** si no podía cargar su configuración, apuntaba a una dirección de desarrollo. Ahora usa la del mismo sitio, y la configuración queda guardada en el celular.
- **Pestañas internas (subpestañas) de DOVA:** si se cambiaba de pestaña mientras otra seguía cargando (por ejemplo Finanzas → Comisiones), aparecía un error. Ahora el resultado viejo se descarta solo. Vale para todas las secciones.

## Fotos de la clínica en la página web
- Inicio: sección "Antes y después" con comparador deslizable (mouse, dedo o flechas del teclado).
- Tratamientos: bloque destacado "Tratamientos regenerativos con Bio C" (flyer + foto en el sillón), con texto neutro.
- Fotos optimizadas en `frontend/web/img/` (sin datos EXIF/ubicación).
- Service worker pasa a `dova-v13`.
- Tratamientos: el destacado pasa a "Programa Vitamina C IV" con el afiche nuevo (`img/vitamina-c-iv.jpg`, en los colores de la marca). El afiche verde de Bio C queda guardado en `img/bio-c.jpg` por si se quiere volver a usar. Service worker `dova-v14`.

## "No puedo crear cuenta" (migración 0027): cuentas sin email
- Causa: la cuenta dependía de un código por email y el plan gratis de Render bloquea el SMTP. Además, solo podían crear cuenta los pacientes ya cargados con email.
- Ahora no hace falta email ni ningún servicio externo:
  - **Personas nuevas**: "Crear mi cuenta" (nombre, apellido, cédula, celular, email opcional y contraseña) crea la ficha y la cuenta al instante. La ficha queda "sin verificar": ven y reservan turnos; pagos, comprobantes y pagar online se habilitan cuando recepción toca "Verificar identidad" (al ver la cédula). Cada cuenta nueva aparece en "Lo que llegó" y avisa a recepción.
  - **Pacientes con ficha** (o quien se olvidó la contraseña): entran con un **código de 6 números** que genera recepción en DOVA → Página web → "Cuentas de pacientes" (vale 48 horas, 5 intentos, se usa una vez). El botón "Enviar por WhatsApp" abre WhatsApp con el mensaje y el enlace listos. Desde ahí también se puede verificar la identidad o desactivar una cuenta.
  - Una cédula que ya tiene ficha no se puede registrar desde la web (evita que alguien tome la ficha de otro): la página ofrece pedir el código por WhatsApp.
- El email queda opcional (solo avisos de pagos aprobados/rechazados): Brevo por API web (`BREVO_API_KEY`, `MAIL_REMITENTE`) o SMTP en planes pagos.

## Eliminar pacientes (admin)
- Pacientes: botón "Eliminar" en cada fila y "Eliminar paciente" en la ficha, solo para quien tiene el permiso `pacientes.delete` (el admin).
- La confirmación avisa qué pasa (turnos que se cancelan, cuotas sin pagar, cuenta web que se cierra) y pide escribir ELIMINAR.
- Es una baja: deja de aparecer en Pacientes, buscadores y agenda; se cancelan sus turnos próximos y se cierra su cuenta web. La historia clínica, pagos y facturas se conservan (obligación legal y la caja depende de ellos).
- "Ver eliminados" lista los dados de baja con "Restaurar". Si se intenta crear otro paciente con la misma cédula, avisa que hay uno eliminado para restaurar.
- De paso: el buscador de la pantalla Pacientes no hacía nada; ahora filtra mientras se escribe.

## Tiempo real (migraciones 0028 y 0029)
- **Cómo funciona**: la base avisa por LISTEN/NOTIFY (canal `dova_cambios`, con triggers en turnos, pacientes, odontólogos, lista de espera, web_*, notificaciones, pagos, caja, facturas, presupuestos, planes y cuotas, tickets). El servidor mantiene una conexión escuchando y lo reenvía al instante (Server-Sent Events en `GET /api/eventos`, con el token en el encabezado) a las pantallas abiertas de esa clínica. El aviso solo dice qué tabla cambió, nunca datos: cada pantalla vuelve a pedir lo suyo con sus permisos. Los avisos personales (notificaciones) van solo a su destinatario.
- **Campanita** arriba a la derecha (los 3 diseños, compu y celular): número de avisos sin leer, cartel al llegar uno nuevo, "(N)" en el título de la pestaña, lista con "Marcar todo como leído"; tocar un aviso lleva a donde corresponde (p. ej. un pago va directo a "Pagos para revisar"). Punto verde = en vivo; gris titilando = reconectando.
- **Pantallas que se actualizan solas**: Inicio, Agenda, Lista de espera, Caja del día, Pacientes, turnos y presupuestos de la ficha, Facturación (resumen y listado) y Página web (Lo que llegó, Pagos para revisar, Cuentas de pacientes). Si hay una ventana abierta o el usuario está escribiendo, espera a que termine para no borrar nada.
- Si se corta internet o el servidor se reinicia, se reconecta solo y se pone al día. La conexión se renueva sola cuando vence el token.
- **"Pedir mi código"** en la página (Mi cuenta → Tengo un código, y cuando alguien intenta registrarse con una cédula que ya es paciente): deja cédula y celular; el pedido aparece al instante en "Lo que llegó" con el botón "Dar código" (que abre WhatsApp al número que dejó y marca el pedido como atendido).
- De paso: el botón de tema en el celular quedaba solo arriba; ahora avisos, tema y salir van juntos a la derecha.

## Fase 1 — clínica integral (migración 0030) — ver también la auditoría
- Fotos y estudios: el archivo se guarda en la base (antes iba al disco de Render, que se borra en cada actualización, y no había forma de verlos). Tipo validado por contenido (JPG/PNG/WEBP/PDF/DICOM), descarga solo con permiso, vínculo a consulta/pieza/tratamiento del mismo paciente, reclasificar y eliminar auditados.
- Historia clínica: borradores editables (`PUT /historia-clinica/:id`), firmadas inmutables (409 → enmienda), piezas FDI validadas, contexto de consulta en un pedido.
- Modo Consulta nuevo (`frontend/shared/ext/ext-clinica.js`): ligado al turno (pasa a "en consulta"), datos clínicos del paciente a la vista, consulta con autoguardado en la base, "Finalizar consulta" (firma + odontograma de las piezas + turno atendido) y accesos rápidos reales (incluye presupuesto, pago y próxima cita).
- Ficha 360°: pestañas Fotos y estudios (galería, visor, antes/después), Recetas y Notas internas; resumen con última consulta, próxima cita, alergias y notas importantes.
- Auditoría con IP y resultado: login, login fallido, bloqueo, logout, cambio de clave y accesos denegados (403).
- Odontólogo: permiso `agenda.create` para dar la próxima cita.

## Fase 2 — tratamientos, recetas, Mi día y agenda (migración 0031)
- Etapas de tratamiento con estado (pendiente / en progreso / completado / cancelado), fecha de inicio y de realización, profesional, piezas, observaciones, materiales (descuentan stock), fotos y estudios propios. Protocolos listos (endodoncia, restauración, implante, prótesis fija, exodoncia). El tratamiento pasa a "en proceso" con la primera etapa iniciada; las canceladas no cuentan en el progreso. Plan en PDF.
- Recetas: varios medicamentos con concentración, presentación, dosis, frecuencia, duración, vía e indicaciones; verificación de alergias y medicación antes de emitir; PDF para imprimir con firma y matrícula; anulación con motivo (nunca se borran); vínculo a la consulta. En la consulta, la receta trae la medicación indicada.
- Mi día: agenda propia del odontólogo (hoy en hora de Paraguay) con duración, sillón y estado (en espera / en consulta / finalizado) y botón Iniciar / Continuar / Ver consulta; pendientes nuevos: recetas pendientes y presupuestos sin aceptar. Corregido: "Iniciar consulta" desde Mi día no abría el turno.
- Agenda: botón "Llegó (en espera)" en el turno de hoy y marca "en espera" / "en consulta" en el calendario.

## Fase 3 — presupuestos, cobros, caja y facturación (migraciones 0032 y 0033)
- Cobros: anular requiere el permiso nuevo `pagos.anular` (el admin lo tiene; se puede dar a otro rol desde Usuarios → Roles) y un motivo; el cobro guarda motivo, quién y cuándo. Si el cobro había entrado a la caja abierta, se registra la devolución en la caja (antes el arqueo esperaba un dinero que ya no estaba).
- Caja: botón "Devolución" (egreso marcado como devolución) y concepto obligatorio en los movimientos.
- Presupuestos: cambios de estado validados en el servidor (ej.: un aceptado no vuelve a borrador; uno con cobros no se cancela), vencimiento automático por vigencia (queda en la auditoría) y "Crear plan de tratamiento" desde un presupuesto aceptado (un plan por ítem, con precio y pieza, sin duplicar).
- Facturación: columnas listas para la facturación electrónica SIFEN (CDC, estado y respuesta del envío, XML; modo de emisión, ambiente e ID de CSC en la configuración). Hoy no se envía nada a la SET: es la base para conectar el servicio de firma y envío.

## Fase 4 — inventario por lotes, laboratorio, consentimientos y documentos (migración 0034)
- Inventario: cada entrada guarda lote y vencimiento; las salidas descuentan primero del lote que vence antes (o del lote elegido). El stock es la suma de los lotes. Nueva subpestaña "Por vencer" (30/60/90/180 días) con "Dar de baja", ventana "Lotes" por insumo, "Editar" insumo (queda auditado antes/después) y motivo obligatorio en pérdida, vencimiento y ajuste. La compra acepta lote y vencimiento por ítem y valida que los insumos sean de la clínica.
- Laboratorio: botón "Archivos" en cada trabajo (ficha y Clínica → Laboratorio) para subir fotos de color, PDF y modelos STL (hasta 30 MB, validados por contenido). Solo quien subió el archivo o un administrador puede quitarlo; todo queda en la auditoría.
- Consentimientos: no se pueden borrar (solo anular, con permiso), no se firman dos veces y la firma debe ser una imagen válida.
- Documentos PDF nuevos: historia clínica completa, consulta individual y estado de cuenta. Pestaña "Documentos" en la ficha con todos los PDF reales del paciente (consultas, consentimientos, planes, presupuestos, recetas y recibos) para ver, imprimir o descargar. "Imprimir consulta" en una consulta finalizada. Exportar la historia clínica queda auditado.

## Fase 5 — seguimiento, portal del paciente, reportes y auditoría (migraciones 0035 y 0036)
- Seguimiento: nueva pestaña "Para contactar" (la primera de Seguimiento). Detecta en el momento tratamientos sin terminar o atrasados, controles pendientes, pacientes que no volvieron (6 a 24 meses), presupuestos sin aceptar, saldos pendientes y citas perdidas. Cada caso se gestiona con resultado, canal, nota, próximo contacto, responsable y estado (pendiente, en gestión, resuelto o descartado con motivo), y tiene su historial. También se pueden crear seguimientos a mano. Incluye WhatsApp con mensaje armado y descarga en Excel. Todo queda auditado.
- Portal del paciente: nueva sección "Mi tratamiento" con los próximos controles, los tratamientos y sus etapas, presupuestos, recetas y estudios, todos descargables en PDF o imagen. En "Mis datos" el paciente actualiza su contacto y sus antecedentes (alergias, medicación, enfermedades, grupo sanguíneo y contacto de emergencia); recepción recibe un aviso y queda auditado el antes y el después. La información clínica solo se ve con la identidad confirmada.
- Estudios: casilla "Visible para el paciente" en la ficha. Ningún estudio se comparte por defecto.
- Reportes: nuevo centro de reportes con 18 reportes reales:
  - Clínicos: tratamientos realizados y pendientes, procedimientos más realizados, diagnósticos, pacientes nuevos y recurrentes, y producción por odontólogo.
  - Financieros: resumen con ticket promedio, cobros, facturación, saldos pendientes, cuotas vencidas, métodos de pago, e ingresos por odontólogo y por tratamiento.
  - Agenda: asistencia, ausencias, cancelaciones, ocupación y horas utilizadas y disponibles.
  - Filtros por fecha, odontólogo, tratamiento, estado, método de pago y usuario.
  - Exportación a PDF, Excel y CSV con el permiso nuevo `reportes.export` (el administrador lo tiene). Cada exportación queda auditada.
- Auditoría: filtros por acción y resultado (correcto, denegado o fallido), columna de IP, detalle con tabla de antes y después, y descarga en CSV (también auditada).

## Fase 6 — Ctrl+K, celular, rendimiento y seguridad (migración 0037)
- Centro de comandos: Ctrl+K (⌘K en Mac) o el botón 🔍 del encabezado, que en el celular queda como ícono.
  - Busca secciones, acciones rápidas y datos reales (pacientes, turnos, presupuestos, cobros, facturas, tickets y usuarios).
  - Acciones rápidas: nuevo turno, nuevo paciente, Mi día, caja, pacientes para contactar, insumos por vencer, reporte de cobros e historial de cambios.
  - Al elegir un paciente ofrece: abrir ficha, iniciar consulta, darle un turno, registrar un cobro y ver documentos.
  - Todo filtrado por permisos (lo que el usuario no puede usar no aparece) y validado otra vez en el servidor. Se maneja con flechas, Enter y Esc.
- Celular: las pestañas de la ficha y las subpestañas van en una sola fila que se desliza, en lugar de ocupar varias filas.
- Rendimiento: 15 índices nuevos para las consultas por paciente. La bandeja de seguimiento pasó de 0,8 s a 0,08 s y los saldos de 0,28 s a 0,03 s; todas las pantallas cargan en menos de medio segundo.
- Seguridad: prueba nueva de la matriz de permisos con 4 roles. Cubre endpoints sensibles, falta de token, token adulterado, parámetros con inyección (nunca dan error 500) y que los accesos denegados queden auditados.

## Cierre integral (migración 0038)
- Prueba de punta a punta del recorrido completo del punto 35. Cubre: paciente → turno → llegada → sillón → consulta con diagnóstico y piezas → tratamiento con protocolo de etapas → evolución → materiales (descuenta stock) → foto vinculada → receta → odontograma → firma → turno atendido → expediente de la pieza → presupuesto → aceptado → plan → pago → saldo → factura → próxima cita → seguimiento → 7 PDF reales. Resultado: 38/38.
- Seguimiento:
  - Corregido: varios casos creados a mano se pisaban entre sí y solo se veía el último.
  - Corregido: los casos con contacto agendado para hoy podían quedar fuera de la lista.
  - La bandeja ahora tiene paginación (100 por página) y la descarga en Excel incluye todos los casos.
- Derivaciones:
  - El adjunto se guarda en la base y se valida por contenido. Antes quedaba en el disco del servidor, que en Render se borra, y no había forma de descargarlo.
  - Nuevo PDF "Informe de derivación" con el motivo, las alertas y las últimas consultas, que aparece en Documentos de la ficha.
  - El listado ya no expone la ruta interna del servidor y se valida que el profesional sea de la clínica.
- Ayuda técnica: los adjuntos también se guardan en la base. Los viejos se siguen leyendo del disco si existen.
- Ctrl+K: se agregaron las acciones para un paciente "Nueva receta", "Nuevo presupuesto" y "Abrir odontograma", y la búsqueda de tratamientos del catálogo.
- Tablet: 16 pantallas sin desbordes en los 3 diseños, en vertical y en horizontal.

## Auditoría de seguridad y endurecimiento (migración 0039)
Informe completo en `SEGURIDAD.md`, con cada hallazgo, la solución y la prueba que lo verifica. Pruebas reproducibles en `backend/tests/seguridad/`.
- Crítica: la contraseña inicial obligatoria ahora la exige la API, no solo la pantalla.
- Altas:
  - Anti-escalada de privilegios en usuarios y roles.
  - Cierre inmediato de sesiones al cambiar la contraseña, dar de baja o cambiar el rol, y al cerrar sesión.
  - Rotación de refresh tokens con detección de robo.
  - Política de scripts estricta, sin scripts en línea.
  - Datos de salud ocultos para quien no tiene permisos clínicos.
- Medias y bajas:
  - Errores sin detalles internos.
  - Archivos validados por contenido.
  - CORS solo para el propio sitio.
  - Registros sin búsquedas ni tokens.
  - Contraseñas más fuertes.
  - Límites de pedidos.
  - Auditoría inmutable en la base.
  - Dependencias sin vulnerabilidades.
  - Algoritmo JWT fijo.
  - Cabeceras completas.

## Auditoría de seguridad 2 (migraciones 0040 y 0041)
Informe completo en `SECURITY-AUDIT.md` (hallazgo, severidad, archivo, causa, impacto, solución, prueba y estado) y pruebas en `SECURITY-TESTS.md`.
- Crítica: el seed nunca deja `admin`/`admin`. En producción la reemplaza por `ADMIN_PASSWORD` o por una aleatoria que se muestra una vez en el registro del deploy; si ya se cambió, no la toca.
- Altas:
  - Sesión en cookies `HttpOnly` `SameSite=Strict` con anti-CSRF. El token de acceso vive solo en memoria. Las sesiones viejas se migran solas.
  - "Cerrar sesión en todos los dispositivos" y "Cerrar todas sus sesiones" desde la ficha de un usuario.
  - Cobro aplicado a una cuota: tiene que ser del mismo paciente y cubrirla.
  - Profesional y proveedor de otra clínica rechazados al vincular.
  - Usuario de base `dova_app` de mínimo privilegio (script listo; se activa con `APP_DATABASE_URL`).
- Medias y bajas:
  - Validación única de importes.
  - Vencimiento de la sesión por inactividad (7 días) y absoluto (30 días).
  - Avisos en tiempo real solo para la clínica correspondiente, con topes de conexiones y corte al cerrar sesión.
  - Límites de pedidos configurables, con almacén compartido opcional en Postgres.
  - Registro web con respuesta genérica (anti-enumeración).
  - Rutas de archivos viejos encerradas en la carpeta de subidas.
  - `nodemon` reemplazado por `node --watch`: `npm audit` da 0.
  - `npm run lint` (ESLint) y `npm run build` (verificación de sintaxis).

## Menú con segundo nivel (pestañas de cada herramienta)
- Dentro de Movimientos y Reportes, las herramientas con pestañas muestran una flecha (›): Agenda, Caja, Facturación, Seguimiento, Página web, Clínica, Inventario, Tratamientos y Finanzas.
- Al pasar el cursor por una herramienta se abre al costado un panel con sus opciones (por ejemplo, Clínica → Sala de espera, Asistencia del personal, Laboratorio, Esterilización, Equipos…). Al elegir una se entra directo en esa pestaña.
- El clic sobre la herramienta despliega el panel en vez de entrar. Las secciones sin pestañas (Inicio, Pacientes, Estadísticas…) siguen entrando directo.
- Se puede llegar al panel en diagonal sin que se cierre. Si no entra a la derecha, se abre a la izquierda.
- Teclado: → entra al panel, ← vuelve, Esc cierra.
- En el celular, dentro del menú ☰, funciona como acordeón: tocar la herramienta despliega sus opciones debajo.
- Cada opción respeta los permisos de la persona. Una prueba (ui-submenu) verifica, para administración, recepción y odontólogo, que el menú ofrezca exactamente las pestañas que dibuja cada sección y que abra la elegida.
- Archivos: `shared/app.js` (definición `subs` en el menú), `shared/ext/ext-core.js` (pestaña inicial pedida desde el menú), `shared/base.css` y `tecnico/skin.css`.

## Estilo más sobrio y técnico
- Esquinas casi rectas (2px) en todo el sistema; los círculos quedan solo para puntos y avatares.
- Indicadores en una franja dividida por líneas finas, en lugar de una tarjeta redondeada por número. La alerta se marca con el número en rojo, sin recuadro rojo.
- Sin sombras decorativas: solo menús, modales y avisos flotantes tienen una sombra corta.
- Tablas sin caja alrededor, solo líneas entre filas. Pestañas subrayadas en lugar de "píldoras".
- Alertas médicas con una marca lateral en lugar de un recuadro de color. Login sin recuadro doble.
- Gráfico de Facturación: textos a escala normal (antes se veían gigantes) y barras rectas.
- Todo en `shared/sobrio.css`, que se carga después del diseño elegido. Valores de radio unificados en `base.css`, `ext.css` y los 3 `skin.css`.

## Sin emojis en la interfaz
- Se quitaron todos los emojis de las pantallas del personal, del portal y del mensaje de cumpleaños.
- Donde el emoji era el ícono de un botón (acciones de la consulta, buscador Ctrl+K, línea de tiempo clínica, accesos del inicio, botón claro/oscuro), ahora hay íconos lineales monocromos (`shared/iconos.js`). Toman el color del texto y se ven iguales en todos los equipos.
- Donde acompañaba a un texto ("Imprimir", "Instalar app", avisos, estados vacíos), se dejó solo el texto. La asistencia del personal usa un punto de color para el estado.
- Se mantienen los signos tipográficos: flechas, ✓, ✕ y ☰.
- En el celular, los montos largos de las franjas de indicadores pueden partirse y ya no desbordan la pantalla.

## Vincular usuarios a odontólogos desde Usuarios
- Administración → Usuarios tiene la columna "Odontólogo" y el botón "Vincular odontólogo" o "Cambiar odontólogo" en cada fila. Se puede elegir uno o dejarlo "Sin vincular".
- "Nuevo usuario" permite vincular el odontólogo en el alta (es opcional).
- Un odontólogo se vincula a un solo usuario activo; los ya tomados aparecen deshabilitados con el nombre de quién los tiene. El servidor lo valida (409), igual que que sea de la misma clínica, y también al reactivar a un usuario dado de baja.
- El cambio rige al instante: el servidor toma el vínculo de la base en cada pedido, no del token, y la renovación de sesión actualiza "Mi día" sin volver a entrar. No se cierra la sesión de nadie.
- Queda en el historial de cambios (antes y después). Requiere el permiso `usuarios.manage`.
- El listado de usuarios muestra hasta 200 (antes 20). El tamaño de página queda acotado.

## Eliminar usuarios (migración 0042) e Inicio fuera de Movimientos
- Administración → Usuarios tiene el botón "Eliminar" en cada fila, con una confirmación que explica qué pasa. No aparece para uno mismo ni para el administrador protegido.
- Si el usuario nunca usó DOVA (creado por error), se borra por completo.
- Si ya registró algo (turnos, cobros, consultas, auditoría), queda eliminado:
  - no puede entrar y se cortan sus sesiones al instante;
  - sale de la lista;
  - se liberan su nombre de usuario y su odontólogo;
  - su nombre se mantiene en el historial de lo que hizo.

  Borrarlo dejaría registros clínicos y de caja sin autor.
- Protecciones en el servidor: permiso `usuarios.manage`, solo un admin elimina a otro admin, la clínica nunca queda sin administradores activos, cada clínica solo ve sus usuarios. Queda en el historial de cambios.
- La revisión de "¿tiene actividad?" usa `pg_catalog`, así funciona también con el usuario de base restringido `dova_app`. Si igual algo impide el borrado, se hace la baja.
- "Inicio" quedó como botón propio en la barra, a la izquierda de Movimientos, en los 3 diseños y en el menú del celular.

## Al abrir DOVA siempre se pide la contraseña
- La sesión vale solo en la pestaña donde se inició. Recargar la página o cambiar de diseño no la cierra (es la misma pestaña).
- Una pestaña o ventana nueva, el navegador recién abierto o la app instalada piden usuario y contraseña.
- La cookie de sesión `dova_rt` pasó a ser de navegador, sin `Max-Age`: se borra al cerrarlo. El servidor sigue controlando la inactividad (7 días) y el máximo absoluto (30 días).
- Las sesiones guardadas por versiones anteriores también piden ingresar una vez.
- Menú: pasar rápido el cursor de una herramienta a otra ya no cierra el panel recién abierto (un solo temporizador compartido).

## Estados vacíos, de carga y hover; botones y campos compactos
- Botones más chicos (30px de alto, 13px) y campos de texto/listas a la misma altura, para un aire más técnico. En pantallas táctiles quedan en 36px para que se puedan tocar bien.
- Carga:
  - mientras se espera al servidor, una barra fina arriba de todo;
  - el botón que se tocó muestra un indicador girando y no se puede volver a tocar hasta que termina (evita guardar dos veces);
  - los "Cargando…" muestran barras grises de relleno.
- Vacíos: las listas sin datos muestran un ícono y un mensaje sobrio ("Sin proveedores.", "Todavía no hay nada cargado.") con una pista de qué botón usar para cargar el primero.
- Hover en botones, pestañas, campos, filas de tablas con acciones, resultados del buscador, indicadores y tarjetas. Foco visible al navegar con teclado.
- Si el sistema pide menos movimiento, las animaciones se desactivan.

## Seguridad, 3.ª ronda: intrusión desde afuera, sesiones abiertas y bloqueo de pantalla (migraciones 0043 y 0044)
- **Sin verificación en dos pasos:** se probó y se retiró por decisión de la clínica. Se entra con usuario y contraseña.
- **Prueba de intrusión desde afuera:** un atacante sin usuario ni contraseña intentó:
  - bajar archivos del servidor;
  - leer la API;
  - falsificar sesiones;
  - inyectar SQL;
  - adivinar contraseñas;
  - averiguar qué usuarios existen.

  No entró en ningún caso. Aparecieron dos fallas, ya corregidas:
  - el ingreso aceptaba usuario y contraseña mandados como listas;
  - un carácter nulo en el usuario hacía fallar al servidor (error 500).

  Ninguna dejaba entrar sin la contraseña correcta.
- **Bloqueo de pantalla por inactividad:**
  - a los 15 minutos sin usar DOVA (en ninguna pestaña) aparece un candado que pide la contraseña;
  - lo que estabas haciendo queda abajo;
  - recargar la página no lo saltea;
  - 5 contraseñas mal cierran la sesión.
- **Sesiones abiertas** (Configuración → Seguridad):
  - lista de dónde está abierta la cuenta (navegador, IP, última actividad);
  - "Cerrar" en cada una, que corta esa sesión al instante.
- **Política de la clínica** (admin, Configuración → Seguridad): minutos hasta el bloqueo (5 a 120, o nunca).
- **Avisos de seguridad en la campanita** para los administradores:
  - cuenta bloqueada por contraseñas mal;
  - sesión robada y reutilizada;
  - desbloqueo fallido.
- Detalle técnico y pruebas en `SECURITY-AUDIT.md` (sección 0) y `SECURITY-TESTS.md`.

## QA completa (octubre 2026): errores encontrados y corregidos
Se probó todo DOVA como un QA:
- cada ruta de la API (unos 4.400 pedidos) con datos vacíos, tipos incorrectos, IDs inexistentes, textos enormes y parámetros absurdos;
- todas las pantallas y pestañas, con los 4 roles, en los 3 diseños, en escritorio, tablet y celular;
- los formularios mandados vacíos;
- modo claro y oscuro;
- la página web y el portal del paciente;
- más toda la regresión.

**Errores corregidos:**
- **Importes con punto de miles:** escribir "150.000" en un precio o monto se guardaba como **150 Gs.** (el navegador tomaba el punto como decimal). Ahora el punto y la coma de miles se ignoran al tipear o pegar en los campos en guaraníes. Los campos con decimales (mm, kg, °C) siguen igual.
- **Barra de arriba en tablet (769 a 1199 px):** el menú se apretaba en una columna y quedaba tapado por la campanita y el buscador, en los 3 diseños. Ahora va en su propia fila.
- **Moderno con el equipo en modo oscuro:** la pantalla quedaba mezclada (fondo claro con colores del modo oscuro) y con poco contraste. Ahora sigue al sistema.
- **"Hoy" después de las 21 h:**
  - la agenda del día, los próximos turnos y la fecha del procedimiento usaban el día UTC y mostraban **mañana**;
  - pasaba lo mismo con la fecha de recepción de un trabajo de laboratorio.

  Ahora usan el día de Paraguay.
- **Edad del paciente:** cumplía años un día antes (la fecha de nacimiento se leía en UTC).
- **Errores 500** con datos mal formados en:
  - alta y edición de odontólogos;
  - alta de roles;
  - recetas;
  - completar un control periódico con una fecha inválida.

  Ahora responden con un mensaje claro.
- **Textos guardados como "[object Object]":** notas del paciente, motivos de anulación, facturas, tipos de control y otros campos que aceptaban un objeto en vez de texto. Ahora se rechaza.
- **Presupuesto con total "NaN":** nunca se guarda un total inválido, la pantalla muestra "-" en vez de "Gs. NaN" y la migración 0045 recalcula los que hubiera.
- **Tablas anchas en tablet** (por ejemplo, Finanzas → Comisiones) empujaban la pantalla. Ahora toda tabla se desplaza dentro de su propia caja.
- **Celdas del periodontograma agrandadas** por el cambio de campos compactos de la tanda anterior (la regla tenía demasiada prioridad). Corregido sin perder el tamaño compacto.
- **Pestañas en el celular:** un leve desvanecido a la derecha avisa que hay más pestañas para deslizar.
- **Contraste:**
  - el número rojo de la campanita casi no se leía en modo oscuro;
  - la opción activa del menú del diseño técnico tenía poco contraste.
- Verificación: API sin ningún error 500 en 2.664 pedidos de prueba; pantallas, seguridad y regresión completa en verde.

## Recordatorios de turnos por WhatsApp (migración 0046)
- **Seguimiento → Recordatorios de turnos** se rehízo:
  - cada mensaje trae un **enlace privado** con el que el paciente **confirma o cancela su turno con un toque**;
  - la agenda y la lista se actualizan solas.
- **Funciona ya, sin configurar nada:** "Mandar por mi WhatsApp" abre el WhatsApp de la recepción con el mensaje y el enlace escritos; solo hay que tocar Enviar.
- **Automático con WhatsApp Business** (API oficial de Meta), cuando se conecte:
  - manda solo, a la hora elegida, el día anterior o con 2 o 3 días de anticipación;
  - marca enviado, entregado, leído y respondido;
  - si el paciente contesta "SÍ", confirma el turno;
  - si contesta "NO" o "reprogramar", avisa a la recepción en la campanita.
- **Protecciones:**
  - un solo recordatorio por turno, aunque haya dos procesos a la vez;
  - no se manda a turnos confirmados, a pacientes que no aceptan mensajes ni a quien no tiene celular válido;
  - nunca de noche;
  - si falla, avisa y deja "Reintentar";
  - los avisos de Meta se verifican con su firma;
  - del enlace solo se guarda su huella.
- Pasos para conectar WhatsApp Business: `docs/WHATSAPP.md`. Un flujo de GitHub (`.github/workflows/recordatorios.yml`) despierta al servidor gratuito de Render para que se manden aunque nadie use DOVA.
- **También en esta tanda:** "Configuración de la clínica" aceptaba listas u objetos como nombre o email y los guardaba mal (se vio como `{"x"}` en la marca). Ahora solo acepta texto, valida email y colores, y el nombre es obligatorio.
- Pruebas: `tests/recordatorios.test.js` (45/45, con un WhatsApp falso que imita a Meta) y `tests/ui-recordatorios.js` (21/21: los 3 diseños, celular y la página del paciente).

## Consentimientos firmados en tablet (migración 0047)

- **Firmar en tablet:** desde la ficha → Documentación → Consentimientos → "Firmar en tablet".
  - Pantalla completa que tapa el resto de DOVA.
  - Muestra el texto, quién firma (paciente o responsable con nombre y C.I.), la casilla "Leí y acepto" y el recuadro para firmar con el dedo.
  - Opcional: firma del profesional.
  - Al terminar: "¡Gracias! Devolvé la tablet".
- **Validez:**
  - se guarda fecha y hora, quién del personal estuvo presente, el dispositivo y una huella (SHA-256) del documento firmado;
  - la base **impide** modificar o borrar un consentimiento firmado;
  - si alguien lo altera por fuera de DOVA, la huella no coincide y la lista lo marca.
- Anular uno firmado pide motivo y queda registrado. El PDF lleva las firmas, el firmante, la fecha, la huella y, si corresponde, "ANULADO".
- Pruebas: `tests/consentimientos-firma.test.js` (22/22) y `tests/ui-consentimiento-tablet.js` (8/8).

## Datos de la clínica (migración 0048)

- Dirección, teléfono, WhatsApp y horario de DentCareRC cargados desde su ficha de Google: Nro 49, Pampa Grande, Luque; 0986 451 065; lunes a sábado de 8 a 12 y de 14 a 19.
- Solo completa campos vacíos: si ya se cargó algo a mano en Configuración, no lo pisa.

## WhatsApp de cada odontólogo (migración 0049)

- Cada doctor registra su celular en **Configuración → Mi WhatsApp para recordatorios**.
- En **Seguimiento → Recordatorios** el doctor ve solo los turnos de sus pacientes. Con "Mandar por mi WhatsApp" el mensaje sale de su celular.
- **Automáticos desde el número del doctor:** quien configura carga el "Phone number ID" de Meta en *WhatsApp de cada odontólogo* y marca "Enviar desde su número". Pasos en `docs/WHATSAPP.md`.
- La lista muestra de qué número sale (o salió) cada recordatorio.
- **Protecciones:**
  - un doctor no ve ni manda recordatorios de turnos ajenos (permiso nuevo `recordatorios.propios`);
  - si cambia su número, deja de enviarse desde el viejo hasta que se conecte el nuevo;
  - el aviso de "registró su WhatsApp" llega solo a quien puede conectarlo.
- Pruebas: `tests/recordatorios.test.js` (64/64) y `tests/ui-recordatorios.js` (29/29, incluye el doctor en celular).

## Copias de seguridad automáticas

- `.github/workflows/copias.yml`: copia diaria completa de la base.
  - Verificada antes de guardarse.
  - **Cifrada con AES-256**.
  - Se guardan 30 días.
- `scripts/restaurar-copia.sh` comprueba la huella, pide la clave y restaura.
- Activación y restauración paso a paso: `docs/COPIAS.md`. Necesita dos secretos en GitHub: `DOVA_BACKUP_DATABASE_URL` y `DOVA_BACKUP_CLAVE`.
- Probado acá: copia → cifrado → restauración en una base vacía y sobre una con datos, con los mismos totales. Con la clave equivocada o el archivo alterado, no restaura.

## Diseño "Mecánico", solo para administradores (migración 0050)

- Cuarto diseño, estilo sistema de escritorio clásico:
  - barra de menú en mayúsculas;
  - tira de íconos a la izquierda con accesos a las secciones que el usuario puede ver;
  - área de trabajo bordó, cada pantalla como una "ventana" con barra de título;
  - recuadro **Parámetros activos**: usuario, perfil, clínica, estado de la caja, fecha y reloj;
  - **Ventanas abiertas recientemente** (con el nombre del paciente en las fichas): un toque y se vuelve a abrir;
  - barra de estado abajo y letra Tahoma chica.
- Se elige en Configuración → Apariencia. **Solo lo ve y lo puede elegir un admin**:
  - el servidor rechaza a cualquier otro rol (403);
  - si alguien lo tenía y deja de ser admin, entra con el diseño normal;
  - si un no-admin abre `/mecanico/`, lo manda a su diseño.
- En tablet se oculta la columna de parámetros; en el celular, también la tira de íconos (queda el menú ☰).
- Pruebas: `tests/ui-mecanico.js` (26/26: API, escritorio, tablet, celular, recepción). Regresión de los otros diseños: menú, submenú, tablet, PWA, responsive y vínculos en verde.

## Importar pacientes desde Excel o CSV

- **Pacientes → "Importar desde Excel"** sirve para empezar con los pacientes que la clínica ya tiene en otra planilla o sistema.
- **Paso 1, revisar (no guarda nada).** DOVA muestra:
  - qué columna reconoció como qué dato: entiende los títulos más comunes, como "Nombres", "Cédula", "Celular", "Correo", "F. Nac." o "Nombre completo";
  - cuántos pacientes son nuevos y cuántos ya están;
  - las filas con errores, con su número de fila de Excel (falta el apellido, fecha imposible, email inválido, C.I. repetida en la planilla);
  - una muestra de cómo se van a cargar.
- **Paso 2, importar.** Todo en una sola operación: si algo falla, no queda nada a medias.
  - Si la C.I. ya existe, por defecto no se toca.
  - Opción "completar solo los datos que le faltan": nunca pisa lo ya cargado y pide permiso de editar pacientes.
- Acepta:
  - Excel .xlsx con fechas de Excel, día/mes/año y años de 2 cifras;
  - CSV de Excel en Windows (punto y coma y acentos) o UTF-8.
  - C.I. con puntos: se guarda sin puntos.
  - "Apellido, Nombre" o "Nombre Apellido" en una sola columna.
- **Límites:** hasta 5 MB y 5000 pacientes por archivo; una importación por clínica a la vez.
  - El formato .xls viejo se rechaza explicando cómo guardarlo como .xlsx.
- Planilla modelo descargable. Queda en el historial de cambios quién importó, el archivo y los totales.
- Pruebas: `tests/importar-pacientes.test.js` (37/37) y `tests/ui-importar-pacientes.js` (16/16, escritorio y celular). Barrido de seguridad: 538 rutas, 0 anomalías.

## Puesta en marcha y Datos de la clínica

- **Configuración → Datos de la clínica** (antes no había pantalla para esto):
  - nombre, dirección, teléfono, WhatsApp, email, horario, RUC, web y redes;
  - casilla para usar los mismos datos de contacto en la página web;
  - cada cambio queda en el historial con el antes y el después.
- **Inicio → Puesta en marcha** (solo quien configura la clínica): la lista de lo que falta para empezar, calculada con los datos reales:
  - datos de la clínica;
  - odontólogos;
  - tratamientos con precio;
  - sillones;
  - usuarios del personal (avisa qué odontólogos no tienen usuario);
  - datos para facturar;
  - pacientes;
  - WhatsApp (opcional).
- Cada paso tiene "Ir", que lleva directo a la pantalla donde se carga.
- La lista desaparece sola al completar los pasos, o con "Ocultar" (se vuelve a mostrar desde Datos de la clínica).
- Pruebas: `tests/puesta-en-marcha.test.js` (24/24: API, escritorio y celular). Regresión: menú 75/75, responsive 78/78, tablet, mecánico 26/26. Seguridad: 540 rutas sin anomalías, permisos 65/65, multiclínica 23/23.

## Diseño Mecánico: colores de la clínica y para todos

- Mismo diseño (menú en mayúsculas, íconos a la izquierda, ventanas con barra de título, Parámetros activos, Ventanas recientes, barra de estado), ahora con los colores de DentCareRC:
  - área de trabajo terracota;
  - barras y biseles en crema;
  - títulos en terracota profundo;
  - verde salvia para lo que está bien.
- **Lo puede elegir cualquier usuario**, en el login o en Configuración → Apariencia. Cada uno ve en la tira de íconos solo las secciones que tiene permitidas.
- Los 4 diseños se muestran en una grilla de 2 × 2 (4 en fila en Configuración en pantallas anchas).
- Pruebas: `tests/ui-mecanico.js` 27/27 (admin y recepción; escritorio, tablet y celular). Regresión: menú 75/75, responsive 78/78, primer ingreso, PWA.

## Avisos de cobro por WhatsApp (migración 0051)

- **Finanzas → Avisos de cobro** (permiso nuevo `cobranza.manage`, ya asignado a recepción) muestra:
  - las cuotas que vencen pronto y las vencidas, con los días de atraso;
  - los presupuestos enviados sin respuesta;
  - qué toca avisar hoy y los avisos ya mandados (enviado, entregado, leído, respondió, falló).
- **Cada aviso lleva un enlace privado a "Mi pago"** (vale 30 días, sin cuenta). El paciente ve:
  - lo que debe y los datos para pagar;
  - la opción de mandar el comprobante, que llega a *Pagos para revisar*;
  - en un presupuesto, "Quiero empezar" o "Tengo una consulta", que avisan a la recepción.
- **Automático** (con WhatsApp Business), a la hora elegida:
  - aviso antes del vencimiento;
  - después del vencimiento, repetir cada N días hasta un máximo;
  - presupuestos: a los N días de enviados y una semana después.
- **Sin WhatsApp Business:** "Mandar por mi WhatsApp" abre el mensaje ya armado.
- **Protecciones:**
  - nunca dos veces la misma etapa (lo impide la base) ni dos avisos a mano el mismo día;
  - nunca a quien no acepta WhatsApp, nunca de noche;
  - no se avisa de una cuota cuyo comprobante está en revisión;
  - las respuestas del paciente a un aviso de cobro no se confunden con la confirmación de un turno.
- Pasos para las plantillas de Meta: `docs/WHATSAPP.md`.

## Reserva online con horarios reales de cada profesional

- **Tratamientos → Odontólogos → Horario:** días y horas en que atiende cada uno. Sin horario propio, usa el de la clínica.
- **La página web ofrece un horario solo si se cumplen tres condiciones:**
  - el profesional atiende ese día y a esa hora;
  - está libre;
  - **queda un sillón libre**, contando los turnos de todos los profesionales y los sillones bloqueados (mantenimiento).
- Al reservar, todo se vuelve a controlar con el candado tomado: dos reservas a la vez no toman el último sillón.
- Se aceleró el cálculo: la disponibilidad del mes pasó de 2,7 s a 0,06 s con 63 profesionales.
- Pruebas:
  - nuevas: `tests/cobranza.test.js` 42/42, `tests/ui-cobranza.js` 21/21, `tests/reserva-horarios.test.js` 16/16;
  - regresión: recordatorios 64/64 y 29/29, web 51/51 y 60/60, portal 64/64;
  - seguridad: 549 rutas sin anomalías, permisos 65/65, intrusión 20/20.

## Mensajes automáticos, presupuesto desde el odontograma, visor de radiografías y guías (migración 0052)

- **Turno liberado:**
  - al cancelarse un turno (en la agenda, en la web o en el portal), el horario se ofrece por WhatsApp a la lista de espera;
  - el primero que toca "Quiero este turno" en su enlace queda agendado y confirmado; dos a la vez no pueden tomar el mismo horario;
  - en Agenda → Lista de espera aparecen los **Turnos liberados**, a quién se ofrecieron, y la opción de ofrecerlos a mano.
- **Controles periódicos:**
  - el aviso lleva un enlace para reservar sin cargar datos: el paciente solo elige día y hora, con los horarios libres reales;
  - el turno queda vinculado al control;
  - a mano: Seguimiento → Controles periódicos → "Mandar enlace para reservar".
- **Encuesta después de la atención:**
  - al día siguiente, "del 0 al 10";
  - con 9 o 10 se ofrece la reseña de Google; con 6 o menos llega un aviso a la clínica para llamarlo;
  - los resultados se suman a la satisfacción (NPS) que ya existía.
- **Presupuesto desde el odontograma:**
  - se tocan las piezas o "Marcar las piezas con hallazgos";
  - DOVA sugiere el tratamiento según el hallazgo y arma el presupuesto con los precios del catálogo, editable antes de guardar.
- **Visor de radiografías** (pantalla completa):
  - zoom (rueda, dos dedos o botones) y mover arrastrando;
  - brillo, contraste, negativo y rotación;
  - medir, y calibrar con una medida conocida para ver milímetros;
  - comparar dos estudios lado a lado con los ajustes sincronizados.
- **Guías rápidas** de una página (Recepción, Odontólogo, Administración) en PDF: Configuración → Guías rápidas. Se generan con `docs/generar-guias.py`.
- **Configuración → Mensajes automáticos:** qué sale solo, la hora y el enlace de reseña de Google. Plantillas de Meta: `docs/WHATSAPP.md`.
- **Pruebas:**
  - nuevas: `tests/mensajes.test.js` 35/35 y `tests/ui-mensajes.js` 33/33 (incluye odontograma y visor, escritorio y celular);
  - regresión: cobranza, recordatorios, reservas, web, portal, menú, submenús, responsive, tablet y mecánico, todo en verde;
  - seguridad: 559 rutas sin anomalías, permisos 65/65, intrusión 20/20.

## Tanda: Mi día del odontólogo (13/10/2026)

- **Inicio del odontólogo → Agenda de hoy / mañana** (mañana sirve para preparar el día la tarde anterior). Cada turno muestra "Tener en cuenta":
  - alertas médicas importantes (alergias graves, premedicación, anticoagulantes, presión alta, anamnesis vencida…);
  - primera vez y cumpleaños (con la edad);
  - trabajo de laboratorio que no llegó (o que ya llegó);
  - pagos atrasados: el odontólogo ve solo el aviso, los montos los ve quien tiene permiso de pagos;
  - presupuestos sin aceptar y consentimientos sin firmar.
- "Ver más": última visita, próximo paso indicado en esa consulta, tratamiento en curso con sesiones y detalle de salud.
- Franja arriba con los totales del día y lista de **trabajos de laboratorio por llegar** (atrasados marcados).
- API `GET /api/pendientes/mi-dia?fecha=` (`pendientes.midia.js`): el odontólogo ve solo lo suyo aunque pida otro; admin puede elegir odontólogo. Recepción no tiene acceso (403).
- **Pruebas:** nuevas `tests/mi-dia.test.js` 29/29 y `tests/ui-mi-dia.js` 72/72 (4 diseños, tablet y celular); regresión ui-menu 75, ui-fase6 78, ui-tablet 12; seguridad: 560 rutas sin anomalías, permisos 65/65.

## Tanda: Inicio más limpio (13/10/2026)

- **Todos:** saludo con el nombre ("Buenas tardes, Carmen", sin el título) y una línea con la fecha. Se sacaron los recuadros de números.
- **Administración y recepción:** una sola lista **"Para atender"** con lo que tiene algo pendiente (lo que está en cero no aparece); cada fila lleva a su sección. Turnos de hoy y estado de la caja van en la línea de arriba. Recepción tiene los accesos directos como botones chicos.
- **Puesta en marcha:** muestra solo lo que falta ("Ver todo" despliega el resto).
- **Odontólogo:**
  - agenda con hora, paciente y motivo; "Tener en cuenta" muestra solo los 2 avisos más importantes y "+N más" despliega el resto;
  - el resumen del día es una línea de texto;
  - laboratorio por llegar: hasta 3 trabajos;
  - "Mis pendientes": filas con el total que se despliegan al tocarlas (antes eran pestañas con listas de cientos de pacientes);
  - ya no ve los números de seguimiento de toda la clínica.
- **Pruebas:** `ui-mi-dia` 98/98 (incluye admin y recepción), puesta en marcha 24/24, mecánico 27/27, menú 75, submenús 53, tablet 12, fase6 78, xss 4.

## Tanda: Inicio sin pendientes muestra la marca (13/10/2026)

- Cuando no hay nada para atender (sin filas en "Para atender" ni puesta en marcha; en el odontólogo: sin turnos ese día, sin pendientes y sin laboratorio por llegar), Inicio muestra el **logo grande con "DentCareRC" debajo**, centrado en alto y corrido hacia la izquierda. En celular, más chico.
- Si aparece algo (por ejemplo, turnos en "Mañana"), la marca se va sola.
- "0 turnos hoy" pasa a "Sin turnos hoy".
- Pruebas: `ui-mi-dia` 131/131 (incluye Inicio vacío en admin, recepción y odontólogo, escritorio y celular), puesta en marcha 24/24, mecánico 27/27.

## Tanda: marca de fondo en Inicio (13/10/2026)

- La marca ya no desaparece: con novedades queda **de fondo, difuminada**; sin nada pendiente se ve entera (con una transición suave). No tapa ningún botón.
- Logo más grande que el nombre (240 px en escritorio, 160 px en celular) y más a la izquierda.
- Pruebas: `ui-mi-dia` 133/133, mecánico en verde.

## Tanda: ventanas, Presupuestos, Informes, resumen del día, indicaciones y archivo (14/10/2026)

- **Escritorio con ventanas** (los 4 diseños):
  - Inicio queda siempre de fondo; se sacó el botón "Inicio" del menú (el logo DOVA y el botón "Inicio" de la barra de abajo minimizan todo);
  - cada función del menú se abre en una ventana de tamaño fijo (no se agranda ni se achica), que se mueve por la barra de título, con zoom (− 100 % +, Ctrl + rueda, Ctrl +/−/0), minimizar y cerrar;
  - varias abiertas a la vez, con barra de tareas abajo; una ventana por sección (la ficha y la consulta, una por paciente); botón Volver adentro de la ventana;
  - al recargar vuelven las ventanas abiertas; el candado de inactividad tapa todo y la sesión es una sola (la ventana pide el token a la página principal);
  - en celular cada ventana ocupa la pantalla y se cambia con la barra de abajo.
- **Movimientos → Presupuestos**: lista de todos los presupuestos (buscar por nombre, C.I. o N.º; estado, fechas, odontólogo), detalle con PDF y cambios de estado, y "Nuevo presupuesto" que **no deja guardar sin la C.I. del paciente ni sin tratamientos**. El servidor lo exige en todos los presupuestos (también desde la ficha y el odontograma); la C.I. se puede cargar en el mismo paso y no puede ser la de otro paciente. También valida odontólogo y tratamientos contra la clínica.
- **Reportes → Informes**: del día, de la semana, del mes y del año, comparados con el período anterior (si está en curso, con el mismo tramo); gráficos, cobros por método, tratamientos más hechos y por odontólogo; imprimible. "Reportes detallados" quedó como pestaña de Informes.
- **Resumen del día al dueño** (Configuración → Resumen del día): a la hora elegida, por correo y/o WhatsApp; "Ver el de hoy" y "Mandar ahora". Uno por día. Migración 0053.
- **Indicaciones después del tratamiento**: se cargan por tratamiento (con textos sugeridos para extracción, implante, endodoncia, blanqueamiento, limpieza y ortodoncia); salen solas al marcar el turno como atendido (Mensajes automáticos) o a mano desde el turno; página del paciente `web/indicaciones.html`.
- **Archivar pendientes viejos** (Seguimiento → Controles periódicos / Controles después de un tratamiento): los atrasados hace más de 3, 6, 12 o 24 meses se archivan sin borrar; dejan de contar en Inicio, listas y mensajes; "Ver archivados" para restaurarlos.
- Plantillas nuevas de Meta: `indicaciones_tratamiento` y `resumen_diario` (docs/WHATSAPP.md).
- Arreglos encontrados al probar: en el celular el menú quedaba debajo del fondo oscuro; la ventana se reubica si cambia el alto de la barra de arriba; tocar adentro de una ventana cierra los desplegables del menú; el buscador (Ctrl+K) encuentra los botones dentro de la ventana de adelante.
- **Pruebas:** nuevas `ui-ventanas` 53/53, `ui-presupuestos-informes` 28/28, `ui-avisos` 18/18, `informes-presupuestos.test` 28/28, `resumen-indicaciones.test` 42/42. Regresión (adaptada a ventanas): mi-día 133, cobranza 21, importar 16, mecánico 27, mensajes 33+35, recordatorios 29+64, consentimientos 8+22, puesta en marcha 24, menú 75, submenús 53, fase6 78, tablet 12, web 60, portal 52, xss 4, APIs web/portal/facturación. Seguridad: 572 rutas sin anomalías, permisos 65/65, intrusión 20/20.

## Tanda: accesos directos del diseño mecánico (14/10/2026)

- Tira de íconos de la izquierda: se sacaron Inicio, Facturación, Seguimiento, Inventario y Presupuestos. Quedan:
  - **Nuevo turno** (calendario): abre el formulario directo, sin abrir la agenda. El selector de odontólogo muestra **solo los libres** a esa fecha, hora y duración (en su horario de atención, o el de la clínica si no tiene uno propio, sin otro turno ni bloqueo y con algún sillón libre). Si no hay ninguno dice "No hay odontólogos disponibles" y **no deja reservar**. El servidor lo vuelve a verificar (`GET /api/agenda/disponibles`, `soloDisponible` al crear; "forzar" no lo saltea). La agenda normal sigue igual.
  - **Pacientes**: buscador por nombre, apellido o C.I. (no lista a todos) con "Ver ficha", y pestaña "+ Nuevo paciente" (después ofrece "Ver la ficha" o "Reservarle un turno"). Si no lo encuentra, "Darlo de alta" pasa lo escrito al formulario.
  - **Nueva factura** (efectivo) y **Nuevo presupuesto** (tarjeta): abren directo el formulario en su ventana.
  - Informes, Usuarios, Historial de cambios y Configuración, como antes. Cada ícono aparece solo si el usuario tiene el permiso.
- Pruebas: nueva `ui-accesos-mecanico` 32/32; `ui-mecanico` 27/27, `ui-ventanas` 54/54, `ui-presupuestos-informes` 28/28.

## Tanda: planes por clínica y panel de plataforma (15/10/2026)

- **Planes:** cada clínica tiene un plan (Esencial, Base, Completo, Premium) y se le pueden dar o quitar módulos sueltos. Lo que el plan no incluye desaparece del menú y la API lo rechaza (403). La clínica ve qué incluye en Configuración → **Mi plan**.
- **Panel Plataforma** (solo el usuario proveedor): crear clínicas (devuelve una clave temporal que se muestra una sola vez), cambiar plan y mensualidad, **suspender / reactivar** (con motivo) y **anotar los pagos de cada mes** (muestra quién debe). No ve datos de pacientes. Todo queda en el historial de cambios.
- **Ingreso por clínica:** campo "Entro a otra clínica" (código) en el login; recuerda el último en ese equipo.
- **Suspensión:** corta las sesiones abiertas; con la clave mal no revela si está suspendida.
- Los envíos automáticos de WhatsApp y la página web respetan el plan de cada clínica.
- Migración `0054`. Variable nueva opcional: `DOVA_CLINICA_POR_DEFECTO`.
- **Pruebas:** nuevas `plataforma.test` 37/37 y `ui-plataforma` 13/13.

## Tanda: cobro online de cuotas (15/10/2026)

- **Pagar ahora** en la página "Mi pago" del paciente (el enlace de los avisos de cobro): tarjeta o QR por la pasarela (Pagopar). Si ya había un cobro abierto de esa cuota, se reutiliza.
- Cuando la pasarela confirma, DOVA registra el pago solo: cuota pagada, caja e historial, igual que un cobro a mano. **El aviso de la pasarela no se toma como prueba**: se valida la firma y se vuelve a consultar el pedido (pagado y por el monto exacto).
- Si algo no cierra (monto distinto, la cuota ya estaba pagada), queda **Para revisar** y suena la campanita; nunca se registra un pago dudoso.
- Finanzas → **Cobro online** (plan Completo): encender/apagar, ver los cobros y "Volver a consultar" si un aviso no llegó.
- Las claves de la pasarela van solo en variables de entorno del servidor (`PAGOPAR_PUBLIC_KEY`, `PAGOPAR_PRIVATE_KEY`), nunca en la base ni en pantalla.
- Migración `0055`. **Pendiente para activarlo de verdad:** cuenta de comercio en Pagopar, cargar las claves, poner la URL de respuesta y probar un pago real chico.
- **Pruebas:** `cobro-online.test` 33/33 y `ui-cobro-online` 6/6 (con pasarela falsa).

## Tanda: ortodoncia, tablero y cuotas mensuales (15/10/2026)

- **Menú Ortodoncia** (odontólogo y recepción): casos en tratamiento, quién tiene el **control atrasado** (y hace cuántos días), quién debe cuotas y cuánto, y quién está en contención.
- **Cuotas mensuales del tratamiento:** desde el caso se generan las cuotas a partir del honorario, la entrega inicial y la cantidad de meses (o la cuota mensual). Son cuotas normales: aparecen en Mi pago del paciente, se pueden pagar online, entran a los avisos de cobro y a "quién debe".
- La ortodoncia es parte del plan Completo; con otro plan la pestaña y el menú no aparecen y la API la rechaza.
- **Arreglo de fondo:** las clínicas dadas de alta desde el panel de plataforma no recibían los permisos nuevos de cada versión; ahora el seed los reparte a todas.
- Migración `0056`. **Pruebas:** `ortodoncia.test` 22/22 y `ui-ortodoncia` 6/6.

## Tanda: comparador de fotos antes / después (15/10/2026)

- El comparador deslizable ya existía en la ficha (Fotos y estudios). Ahora también: **Lado a lado**, y **Descargar imagen** (las dos fotos con su fecha y el nombre de la clínica, sin datos del paciente) para mandársela al paciente.
- El tablero de **Ortodoncia** tiene el botón **Comparar fotos** de cada caso.
- **Pruebas:** `ui-fotos-comparar` 7/7.

## Tanda: app instalable con avisos push (15/10/2026)

- DOVA ya se instalaba como app; ahora además **avisa en el celular o la compu** (turnos, cobros, mensajes, solicitudes de la web) aunque esté cerrada. Se activa por dispositivo desde **Configuración → Avisos en este dispositivo**, con botón de aviso de prueba.
- **Privacidad:** el aviso solo dice "Tenés un aviso nuevo en DOVA"; los nombres y montos se ven al abrir DOVA, no en la pantalla bloqueada. Al tocarlo, abre la pantalla correspondiente.
- Un dispositivo compartido pasa al último usuario que lo activa; los dispositivos dados de baja por el navegador se limpian solos.
- Hay que cargar una vez `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` (ver README). En iPhone funciona con la app instalada en la pantalla de inicio.
- Migración `0057`. **Pruebas:** `push.test` 18/18 y `ui-push` 8/8.

## Tanda: un solo diseño (mecánico) con modo claro y oscuro (15/10/2026)

- Se eliminaron los diseños Moderno, Minimalista y Técnico y el selector de diseño (en el ingreso y en Configuración). Las direcciones viejas redirigen al diseño único.
- **Modo claro / oscuro:** se elige solo en **Configuración → Apariencia** (se quitó el botón de la barra). Se guarda en la cuenta, así acompaña al usuario en cualquier dispositivo, y llega al instante a las ventanas abiertas. Sin elección, claro.
- El diseño mecánico tiene ahora paleta clara y oscura con los colores de la marca.
- Migración `0058`. **Pruebas:** `ui-mecanico` 33/33 (incluye cambio de modo, otro dispositivo y recarga).

## Tanda: rentabilidad y kits de insumos (15/10/2026)

- **Finanzas → Rentabilidad** (solo el dueño): lo realizado menos insumos, laboratorio y comisión, por tratamiento y por odontólogo, con aviso si hay insumos sin precio de compra. Pruebas: `rentabilidad.test` 15/15, `ui-rentabilidad` 5/5.
- **Arreglo de fondo:** las sesiones de un tratamiento no se podían registrar desde la pantalla (solo por la API), así que comisiones, producción y rentabilidad quedaban vacías en el uso real. Ahora el plan del paciente tiene **Registrar sesión** (fecha, profesional, qué se hizo).
- **Kits por tratamiento** (Inventario → Kits por tratamiento): qué insumos se usan en cada sesión. Al registrar una sesión se descuentan solos (se puede desmarcar), nunca dos veces ni dejando stock negativo; si falta algo la sesión se registra igual y avisa qué faltó; aviso a los admins cuando un insumo llega al mínimo.
- La sesión ahora valida la fecha y que el odontólogo sea de la clínica.
- Migración `0059`. **Pruebas:** `kits.test` 22/22, `ui-kits` 7/7.

## Tanda: mejoras visuales (15/10/2026)

- **Ventanas:** el título ya no se repite adentro (queda solo en la barra de la ventana).
- **Tablas:** los montos nunca se parten en dos líneas y las horas van en formato de 24 horas.
- **Ingreso:** marca de DOVA con el nombre de la clínica, título con la letra del sistema y botón Ingresar a lo ancho.
- **Inicio:** "Turnos de hoy" al lado de "Para atender" (hora, paciente, profesional, estado; el próximo resaltado). En "Para atender" lo urgente (cuotas vencidas, insumos por acabarse, turnos sin confirmar) va marcado y arriba.
- **Barra de abajo:** ahora muestra la caja (abierta y efectivo) y el próximo turno, en vez de repetir el usuario y la clínica.
- **Celular:** barra fija abajo con Inicio, Agenda, Pacientes, Caja y Menú; arriba queda solo la lupa para buscar; las ventanas no quedan tapadas.
- **Campanita:** el número está en rojo solo con avisos nuevos desde la última vez que se abrió; lo ya visto queda en gris.
- **Letra grande:** en Configuración → Apariencia (guardada en la cuenta, migración `0060`). Agranda el contenido de las pantallas, no las barras.
- **Pruebas:** `ui-visual` 20/20, más la regresión de pantallas.

## Tanda: código más fácil de entender y mantener (17/10/2026)

Sin cambios para el usuario: todo funciona igual. Cambia cómo está ordenado el código.

- **Front ordenado en carpetas:** `frontend/app/core` (el motor), `components` (piezas reutilizables), `pages` (una pantalla por archivo) y `styles`. Guía en `frontend/README.md`.
- **Cada pantalla se registra sola** (`DovaPantallas.registrar(...)`): el router ya no tiene una lista gigante de casos. Agregar una pantalla = un archivo nuevo más una línea en el menú.
- Se partieron los archivos grandes (`operativo.js`, `secciones.js`, el viejo `app.js` del front) en pantallas con nombres claros: agenda, caja, inventario, catálogo, seguimiento, finanzas, estadísticas, etc. Los ayudantes comunes (formatos de Gs., fechas, avisos, modales) están en un solo lugar (`ayudantes.js`).
- **Back:** `app.js` arma el servidor en 5 pasos (`arranque/seguridad.js`, `arranque/limites.js`, `rutas.js`, `arranque/frontend.js`, errores). `rutas.js` es el mapa de la API: una fila por módulo. Guía en `backend/README.md`.
- **Revisión automática del front** (`npm run lint:front` desde `backend/`): encontró un error real que ya estaba: **Inventario → Registrar compra** fallaba al abrir el formulario. Corregido.
- El barrido de seguridad ahora lee `rutas.js` y prueba **600 direcciones** (17 que antes no barría).
- **Pruebas:** regresión completa de pantallas (19 archivos), pruebas de API y suites de seguridad.

## Tanda: bordes de ventana más marcados (19/10/2026)

- Las ventanas tienen un marco de 2px con una línea oscura por fuera y más sombra. La ventana de adelante lleva el color de la marca; las de atrás, un tono apagado, así se distingue cuál está activa. Lo mismo para los cuadros que se abren encima (formularios, confirmaciones).
- Funciona en modo claro y oscuro (en oscuro el marco es terracota claro para que resalte). En el celular la ventana sigue a pantalla completa, sin marco.
- **Pruebas:** `ui-ventanas` 46/46, `ui-mecanico` 33/33, `ui-visual` 20/20.

## Tanda: odontograma dibujado con dos vistas (31/10/2026)

- Cada pieza es un **dibujo en línea de su forma real** (corona y raíces vistas de frente), sin colores. Arriba y abajo son distintas, y cada tipo tiene su forma:
  - incisivos y caninos, con una raíz;
  - el primer premolar de arriba, con raíz bifurcada;
  - los molares de arriba, con tres raíces; los de abajo, con dos;
  - los terceros molares, con raíces fusionadas.
- **Hallazgos marcados con trazo:**
  - caries: punto lleno;
  - restauración, sellante y corona: rayado;
  - prótesis: cuadriculado;
  - endodoncia: conductos;
  - implante: tornillo en lugar de raíz;
  - fractura: zigzag;
  - extracción indicada: X;
  - ausente: pieza punteada y apagada.
  Leyenda abajo.
- **Dos vistas:**
  - **como en la boca**: las arcadas de arriba y de abajo, con cada pieza girada hacia el centro;
  - **en fila**: las 16 de arriba una al lado de la otra y las 16 de abajo debajo.
- El botón **Cambiar de vista** pasa de una a otra con una animación: la boca "se abre" desde los incisivos hacia los molares. Se recuerda la vista elegida.
- Tocar una pieza sigue abriendo su expediente y el presupuesto desde el odontograma funciona igual.
- **Pruebas:** `ui-odontograma` 21/21 (escritorio claro y oscuro, celular sin desbordes).

## Tanda: odontograma completo, para trabajar en la consulta (01/11/2026)

- **Marcar tocando el diente:** al tocar una pieza se abre su editor. Desde ahí se marcan:
  - el estado de **toda la pieza** (sana, corona, prótesis, implante, ausente, extracción indicada, tratamiento realizado, otro);
  - la **endodoncia**, que se guarda aparte, así una pieza puede tener corona y conducto a la vez;
  - una **nota** opcional.
  Se guarda en el momento y el dibujo se actualiza sin recargar.
- **Las 5 caras:** cada pieza tiene debajo el esquema de caras (vestibular, lingual/palatina, mesial, distal, oclusal).
  - En el editor se toca la cara y se elige caries (lleno), restauración (rayado), sellante (puntos) o fractura (cuadros).
  - Mesial queda siempre hacia la línea media y vestibular hacia afuera, como en la ficha de papel.
- **Dientes de leche:** dentición permanente, temporal (51-85) o mixta (las de leche por dentro de la arcada o en filas intermedias).
  - Sale sola por la edad: menor de 6 años, temporal; de 6 a 12, mixta.
  - También se puede elegir, y queda guardado en el paciente. Migración `0061`.
- **Historial:** en "Fecha" se elige un día anterior.
  - Se ve cómo estaba la boca ese día, con las piezas que cambiaron marcadas con recuadro punteado.
  - Abajo aparece la lista de qué cambió hasta hoy (por ejemplo: "Pieza 16 · Oclusal: Caries → Restauración").
  - En una fecha anterior no se puede modificar.
- **Imprimir:** hoja con el nombre del paciente, la fecha, el dibujo en filas y la tabla de hallazgos. Desde la ventana de impresión se guarda como PDF.
- **Seguridad:** el odontograma ahora valida que el paciente y el odontólogo sean de la clínica en todas sus rutas. Antes, modificar no lo validaba de forma explícita.
- **Pruebas:**
  - `odontograma.test` 28/28 (caras, raíz, dentición por edad, historial, otra clínica 404, auditoría);
  - `ui-odontograma` 37/37 (editor, caras, dentición, historial, impresión, oscuro y celular).

## Tanda: simulación 3 (un año de uso) y confirmación al salir (01/11/2026)

- **SALIR pregunta antes de cerrar la sesión:** "¿Estás seguro de que querés cerrar la sesión?" con **Cancelar** / **Cerrar**. Un toque sin querer ya no corta la sesión.
- **Simulación de un año** (03/11/2025 → 31/10/2026) con todos los roles por la API real, sobre una base nueva:
  - más de 51.000 llamadas;
  - 13.847 turnos y 10.572 cobros;
  - 312 cajas, 52 presupuestos y 37 planes de pago;
  - 2.955 cambios de odontograma;
  - 156 sesiones con kits;
  - ráfagas simultáneas y 780 entradas maliciosas.
  Resultado: **0 errores del servidor**. Detalle en el informe del proyecto.
- **Corregido: un odontólogo veía las liquidaciones de comisiones de sus colegas** (hallazgo que ya figuraba en la simulación 2).
  - Ahora cada odontólogo ve solo las suyas (listado, filtro y detalle).
  - El administrador las sigue viendo todas.
  - Se hizo con una opción general (`soloPropio`) del armador de rutas, que sirve para cualquier otra tabla que lo necesite.
- **Corregido: cuotas con centavos.** Las cuotas de los planes de pago (y de ortodoncia) son ahora guaraníes enteros; la última se lleva la diferencia y la suma cierra exacta.
- **Pruebas que quedaron viejas por el escritorio con ventanas** (Configuración y Pacientes se abren en ventana): actualizadas `ui-sesiones` y `ui-seguridad-cuenta`.
- **Pruebas que dependían de datos de la base vieja:** ahora se arman solas.
  - Paciente marcador de la clínica A en `preparar.js`.
  - Configuración web y tratamiento base en `cobranza` e `informes`.
  - Identificadores únicos del WhatsApp falso.
- **Pruebas:** `correcciones-sim3.test` 9/9, más todas las de servidor, seguridad y pantallas (ver informe).

## Tanda: DOVA producto independiente y paleta "grafito y verde" (10/11/2026)
- **DentCareRC deja de ser cliente.** Se sacó todo lo suyo del código: nombre en títulos, manifiesto, login, correos, PDF y guías; código de clínica por defecto (`dova`); afiche de Vitamina C, fotos de antes/después y del sillón de la web pública; dirección y teléfonos del seed.
- **Migración 0062:** la clínica "dentcarerc" de la base pasa a llamarse **DOVA** (código `dova`) y se borran sus datos de identidad (contacto, redes, logo, datos fiscales, textos de la web). No se borran pacientes, turnos ni usuarios. Si ya existe una clínica `dova`, no toca nada.
- **Paleta nueva, mismo diseño y funciones:** grafito para la estructura (escritorio, menú, barras de título) y un único verde clínico para lo importante (botón principal, enlaces, marca). Rojo solo para errores y ámbar para avisos. Claro y oscuro. También en la web pública, comprobantes y facturas en PDF, correos y guías.
- **Íconos de la app** recoloreados (diente claro sobre verde).
- La web pública toma el nombre de la clínica de la base (sin la marca "DentCare" armada a mano).
- **Pruebas:** `ui-mecanico` 33/33, `ui-plataforma` 13/13, `ui-visual` 18/19 (el que falta pide datos de urgencias que la base de prueba vacía no tiene), lint 0, build sin errores.

## Tanda: logo DOVA "diente angular" (10/11/2026)
- Logo nuevo: un diente dibujado con líneas rectas, como pieza mecánica, en trazo claro sobre el verde DOVA.
- Maestro en `frontend/iconos/logo.svg`; de ahí salen los íconos de la app, el favicon, el ícono de iPhone y los maskable (con zona segura).
- El mismo dibujo en la web pública (cabecera, pie y horarios libres) y en el fondo de Inicio. Se quitó el armado "Dent/Care/RC" que quedaba en Inicio.
- Pruebas: `ui-mecanico` 33/33, lint 0.

## Tanda: página de DOVA con planes (10/11/2026)
- Nueva página `/dova/` para ofrecer DOVA a clínicas: qué hace, capturas del sistema, los 4 planes con precio (Esencial Gs. 100.000, Base 150.000, Completo 250.000, Premium 400.000 por mes), seguridad, preguntas frecuentes y contacto por WhatsApp y correo.
- La dirección principal (`/`) ahora abre esta página; el personal entra con "Ingresar" (`/mecanico/`, igual que antes). `WEB_EN_INICIO=true` sigue mostrando la web de la clínica.
- "Varias sedes" figura como próximamente; el cobro online no se anuncia hasta probarlo con una cuenta real.
- La pantalla "Sin conexión" de la app tenía todavía los colores viejos: corregida.
- Revisada en escritorio, tablet y celular: sin desbordes ni errores de consola.

## Tanda: página de DOVA, más funciones y precios nuevos (10/11/2026)
- Precios nuevos: Esencial Gs. 190.000, Base 290.000, Completo 450.000 y Premium 690.000 por mes (siguen por debajo de la competencia internacional).
- Nueva sección "Todo lo que incluye": 39 funciones que ya existen, en 6 grupos (agenda, clínica, pacientes, dinero, gestión, informes), con enlace en el menú.
- El menú de secciones se oculta por debajo de 1060 px para que la barra no se parta en dos renglones.

## Tanda: página de DOVA con identidad paraguaya (10/11/2026)
- Nueva sección "Hecho acá, para que las clínicas de acá crezcan": guaraníes sin centavos, IVA 10/5/exento, teléfonos +595 y WhatsApp, hora de Paraguay, seguros/IPS y soporte local.
- Toques de guaraní con medida: "Ñane retã", "Mba'éichapa", "Jajotopata" y "Aguyje".
- Corregido: la página hablaba de "facturas"; DOVA emite comprobantes internos (la factura electrónica SIFEN figura como próximamente).
- El guaraní no se notaba (estaba abajo y en letra chica): ahora la portada abre con "Mba'éichapa" destacado en verde, y "Ñane retã" y "Ñañomongeta" (conversemos) encabezan la sección de Paraguay y el cierre con el mismo estilo.

## Tanda: la app instalada abre directo en el ingreso (11/11/2026)
- Desde que la dirección principal muestra la página de DOVA, la app instalada pasaba primero por esa página. Ahora abre directo en el ingreso del sistema:
  - el manifiesto arranca en `/mecanico/?app=1`;
  - `/?app=1` (lo que tienen guardado las apps instaladas antes, sobre todo en iPhone) redirige a `/mecanico/`;
  - tocar un aviso push también abre el sistema directo.

## Tanda: npm audit en 0 (11/11/2026)
- `npm audit fix`: body-parser, multer, nodemailer y qs a versiones corregidas.
- `glob` dentro de node-pg-migrate forzado a 14.0.4 (override). La alternativa de npm (`--force`) bajaba node-pg-migrate de 9 a 7. Probado: las 62 migraciones y el seed corren en una base nueva.
- `uuid` dentro de exceljs forzado a 11.1.1 (override). Probado: los Excel se generan y se vuelven a abrir.
- Resultado: `npm audit` → 0 vulnerabilidades.

## Tanda: simulacro de 1 año de uso intensivo (11/11/2026)
- Simulación de un año completo en una base nueva: 11.792 pedidos con 3 odontólogos, recepción y caja. Resultado: 261 pacientes, 2.451 turnos, 973 pagos, 1.805 cuotas, 795 historias clínicas, 176 recetas, 46 consentimientos, 10 casos de ortodoncia, 187 sesiones y 206 comprobantes. 0 errores del servidor y todas las reglas de la base se cumplen: saldos, stock, caja, cuotas y firmados.
- Revisión visual de las 72 pantallas del menú y de las pestañas del paciente, en modo claro y oscuro, en escritorio y en celular.
- Corregido:
  - los enlaces directos a una pestaña (`#caja/hist`, `#finanzas/cierre`…) abrían la primera pestaña: ahora abren la pedida;
  - en Documentos del paciente aparecía "· ·" cuando faltaba un dato;
  - en celular los indicadores ocupaban un renglón cada uno: ahora van de a dos;
  - Apariencia decía "Fondo crema": ahora dice "Fondo claro";
  - "Cobrado sobre lo realizado" mostraba porcentajes absurdos (2795 %) cuando no se registran las sesiones: ahora muestra "más del 150 %" con la explicación, o pide registrar las sesiones;
  - en Informes y en Producción por odontólogo, "Cobrado" ahora cuenta también los pagos de las cuotas de sus planes de pago (antes solo los pagos directos al presupuesto).

## Tanda: búsqueda, pacientes repetidos e impresión de la agenda (11/11/2026)
- Arreglo urgente: con el cambio de los enlaces a pestañas, el acceso "Nueva factura" abría Facturación en la primera pestaña. Ahora abre el formulario directo, como antes, y los enlaces a pestañas siguen funcionando.
- Búsqueda de pacientes (lista, acceso rápido y búsqueda general):
  - no distingue acentos ni mayúsculas ("jose nunez" encuentra "José Núñez");
  - acepta nombre y apellido juntos, en cualquier orden;
  - encuentra la C.I. con o sin puntos y el teléfono escrito de cualquier forma (con espacios, con 0 o con +595);
  - "%" y "_" ya no funcionan como comodines.
- Alta de paciente: si ya hay alguien con el mismo nombre y apellido, la misma C.I. o el mismo teléfono, aparece un aviso con un botón para abrir esa ficha (no bloquea el alta). Ruta `GET /api/pacientes/parecidos`.
- Alta de paciente desde Pacientes: el botón Guardar se bloquea mientras guarda (un doble clic creaba dos fichas) y al terminar abre la ficha nueva.
- Agenda: botón "Imprimir" con la lista de turnos del período y odontólogo elegidos (hora, paciente, teléfono, tratamiento, estado y una columna "Llegó" para marcar a mano).
- `/api/agenda` sin fechas ni paciente trae desde hace un año, no todos los turnos de la historia.
- Pruebas: `tests/busqueda-pacientes.test.js` (17).

## Tanda: retoques de diseño en Página web (11/11/2026)
- Cuentas de pacientes: el botón "Buscar" se montaba sobre la caja de búsqueda; ahora queda al lado.
- Horario de atención (página web y horario de cada odontólogo): la casilla "y" del segundo horario quedaba arriba de las horas; ahora va en la misma línea.

## Tanda: barrido de la API y detalle del turno (11/11/2026)
- Barrido de toda la API (604 rutas, 48.230 pedidos con datos rotos, IDs falsos y textos con código): 0 errores del servidor, 0 respuestas lentas y ninguna respuesta que muestre detalles internos.
- Los títulos de todas las ventanitas (detalle del turno, alta de paciente, cobros…) salían con otra letra (con serifa): ahora usan la letra de DOVA.
- Detalle del turno:
  - botón "WhatsApp" que abre el chat del paciente con un mensaje listo para confirmar el turno (solo para turnos por venir y con teléfono);
  - botón "Dar otro turno" en turnos atendidos, cancelados o a los que el paciente no vino, con el paciente y el odontólogo ya elegidos.

## Tanda: cargo automático al atender (12/11/2026) — migración 0063
- Al marcar "atendido" un turno con tratamiento, DOVA carga ese trabajo a la cuenta del paciente, al precio que le corresponde: su lista de precios y lo que cubre su seguro.
  - El aviso dice cuánto se cargó.
  - También pasa al terminar la atención desde el flujo de la sala.
- No se carga cuando:
  - el trabajo está en un plan de tratamiento en curso;
  - está en un presupuesto aceptado del último año;
  - es un control de un caso de ortodoncia abierto, porque se cobra por cuotas;
  - el turno no tiene tratamiento o el precio es 0;
  - la fecha está en un mes cerrado.
- Cada turno genera un solo cargo. Si no correspondía, se anula desde la cuenta corriente y no se vuelve a generar.
- Se puede apagar en Finanzas → Cerrar meses → "Cargo automático al atender". Viene encendido.
- Las atenciones cuentan en:
  - el saldo de la ficha, la cuenta corriente, "quién debe", el seguimiento y Mi día;
  - la producción, las comisiones, la rentabilidad y la serie mensual;
  - el portal del paciente: "Te queda por pagar" y la línea "Atenciones" en Pagos, con su botón para pagar.
- Los turnos que ya estaban atendidos no se cargan para atrás.
- Pruebas: `tests/cargo-atencion.test.js` (21). Siguen bien: rentabilidad, kits, ortodoncia, Mi día, informes y correcciones-sim3.

## Tanda: revisión del portal del paciente (12/11/2026)
- Revisé en un navegador real el portal y las páginas públicas, en escritorio y en celular: ingreso, Turnos, Mi tratamiento, Pagos, Comprobantes, Mis datos, Inicio, Reservar, Tratamientos, Equipo, Contacto, Primera visita, Mi pago y Mi turno. No hay errores de consola ni nada que se salga de la pantalla.
- Corregido:
  - "Te queda por pagar" mostraba Gs. 0 aunque hubiera cuotas sin pagar: solo contaba los presupuestos. Ahora suma lo mismo que lista la pestaña Pagos (cuotas, presupuestos sin financiar y atenciones);
  - en celular las pestañas (Comprobantes, Mis datos) quedaban cortadas fuera de la pantalla: ahora bajan a una segunda línea;
  - Pagos muestra las cuotas vencidas y la próxima de cada plan, y las demás quedan plegadas en "Ver las cuotas que vienen después (N)". Antes era una lista larguísima;
  - en Equipo, la especialidad quedaba pegada al enlace "Reservar con…".
- Atenciones en el portal: se reducen con los pagos a cuenta (sin cuota ni presupuesto) y con los descuentos de la cuenta.

## Tanda: atenciones en Mi pago y en los avisos de cobro (12/11/2026) — migración 0064
- **Mi pago** (el enlace que le llega al paciente): ahora muestra también las atenciones sin pagar. Se pagan informando el comprobante, como un pago a cuenta. El "Pagar ahora" online sigue siendo solo para cuotas.
- **Avisos de cobro** (Finanzas → Avisos de cobro): nueva lista "Atenciones sin pagar", con paciente, qué se le hizo, cuánto debe y los días de atraso.
  - Primer aviso a los 7 días de la última atención.
  - Después se repite como una cuota vencida: cada "repetir cada" días, hasta el máximo de avisos.
  - Salen solos con WhatsApp Business, o a mano con "Mandar por mi WhatsApp" con el mensaje ya armado.
  - Si se le carga una atención nueva, el ciclo de avisos empieza de nuevo.
  - Al pagar, deja de figurar.
  - El ejemplo del mensaje está en "Configurar los avisos".
- **Un solo cálculo**: lo que se debe de atenciones sale de un único lugar (`cargo-atencion.atencionesPendientes`) y lo usan el portal, Mi pago y los avisos. Las atenciones se reducen con los pagos a cuenta y los descuentos de la cuenta.
- **Comprobante en revisión**: si el paciente mandó un comprobante a cuenta que está en revisión, figura "En revisión" y no se le avisa.
- Pruebas: `tests/cobranza-atenciones.test.js` (17). Siguen bien: `cobranza.test.js` (41, con WhatsApp falso), `ui-cobranza.js` (21) y `cargo-atencion.test.js` (23).

## Tanda: portal del paciente más limpio y amigable (12/11/2026)
- **Saludo cercano**: dice "Buen día / Buenas tardes / Buenas noches" con el nombre del paciente y una línea de qué hay en la página. "Cerrar sesión" queda discreto arriba a la derecha.
- **Tres tarjetas de resumen** al entrar, cada una con su acción:
  - **Tu próximo turno**: día, hora y profesional, con "Confirmar que voy". Si no tiene turno, "Reservar turno".
  - **Te queda por pagar**: el monto y las cuotas vencidas en rojo, con "Ver y pagar". Si no debe nada, "Estás al día" en verde.
  - **Tu tratamiento**: el nombre, la sesión en la que va y una barra de avance. Si no tiene tratamiento, el próximo control con "Reservar".
- **Pestañas**: ahora son botones grandes y fáciles de tocar. En el celular, al tocar una se baja directo a esa sección.
- **Turnos**:
  - los próximos tienen el día destacado y "Cancelar" más discreto;
  - de los anteriores se ven los últimos 5 con su estado (Atendido / Cancelado / No asististe) y el resto en "Ver todos".
- **Listas y formularios**: van en tarjetas blancas, sin líneas sobrantes. Cuando no hay nada, se muestra un recuadro con el mensaje (y "Reservar un turno" donde corresponde).
- **Tratamientos en curso**: muestran una barra de avance por sesiones.
- **Mis datos**: nombre, cédula y nacimiento ordenados en una grilla.
- Probado en escritorio y en celular: sin desbordes ni errores de consola. `ui-sesiones` del portal sigue en 21/21.

## Tanda: textos de estado en la ficha (12/11/2026)
- En el Resumen de la ficha, los planes de tratamiento mostraban el estado en crudo ("en_proceso"): ahora dice "En curso". Lo mismo con el estado de los presupuestos ("Aceptado", "Enviado"…).

## Tanda: lista para vender — demostración, datos, legales y monitoreo (29/11/2026)
- **Clínica de demostración**: Plataforma → en una clínica sin pacientes, **Cargar datos de ejemplo**. Crea 36 pacientes, agenda de 6 semanas atrás y 2 adelante (con atendidos que se cargan solos a la cuenta), cobros, dos planes en cuotas (uno con una cuota vencida), 6 presupuestos, odontogramas, evoluciones, inventario (algunos bajo el mínimo), caja de hoy abierta y dos usuarios para mostrar cada rol (`recepcion` y `odontologa`) con su clave. Todo pasa por los servicios de siempre (`plataforma/demo.js`).
  - Seguridad: solo en clínicas vacías; teléfonos `0900…` (WhatsApp se niega a mandarles) y correos `.invalid` (el correo se niega); envíos automáticos apagados. La lista marca la clínica como «Demostración».
- **Proveedor en una base nueva**: con la base recreada en Render, la migración 0054 corría antes de que existiera el admin y nadie quedaba como proveedor (sin acceso a Plataforma). El seed ahora lo marca si no hay ninguno. Prueba de instalación limpia: `tests/seed-proveedor.test.js` (5).
- **Descargar todos los datos**: Configuración → Tus datos → **Descargar todos los datos (Excel)** (solo administrador, permiso `backup.manage`). Una hoja por tabla, con índice; nunca salen contraseñas, claves de 2 pasos, tokens ni enlaces privados; las firmas se marcan como «guardada en DOVA». Queda en la auditoría.
- **Importar tratamientos y precios**: Catálogo → Tratamientos y precios → **Importar desde Excel** (revisión antes de guardar, reconoce «Prestación», «Arancel», etc.; los existentes se saltan o se les actualiza el precio).
- **Saldo anterior al importar pacientes**: columna opcional «Saldo anterior» (o «Deuda», «Saldo»): entra a la cuenta como recargo «Saldo anterior a DOVA (importado)», una sola vez por paciente. Necesita permiso de ajustes y respeta los meses cerrados.
- **Cargar atenciones anteriores**: Finanzas → Cerrar meses → **Cargar atenciones anteriores…**: lista los turnos atendidos sin cargo (de antes de la 0063 o con el cargo apagado), con las mismas reglas que al atender y el precio de hoy; se eligen y se cargan. Si el paciente ya había pagado a cuenta, no queda deuda.
- **Legales**: Términos (`/dova/terminos.html`), Política de privacidad (`/dova/privacidad.html`, según la Ley 7593/2025), aviso de privacidad para pacientes en la web de cada clínica (`/web/privacidad.html`, enlazado en los formularios) y modelo de contrato con acuerdo de encargo de datos (`docs/legal/contrato-servicio.md`). Enlaces en el ingreso y en el pie. El contacto de DOVA pasa a s.dova.py@gmail.com.
- **Monitoreo**: `/api/health/completo` (prueba la base, 503 si no contesta) para un monitor externo; Plataforma → **Estado del sistema** (base, versión, memoria, servicios configurados y últimos 50 errores sin datos personales); aviso a los proveedores cuando hay errores (máximo uno cada 15 min). Guía: `docs/MONITOREO.md`.
- **Copias**: se descubrió que la copia diaria pasaba en verde **sin copiar nada** (faltan los secretos con la base nueva). Ahora falla en rojo para que llegue el aviso. Restauración probada de nuevo con todas las migraciones (`docs/COPIAS.md`).
- Guías: `docs/PUESTA-EN-MARCHA.md` (alta de una clínica y pase de datos) y `docs/PASOS-PENDIENTES.md` (lo que necesita cuentas externas).
- Pruebas nuevas: `demo.test.js` (26), `ui-demo.js` (22), `exportar-todo.test.js` (16), `importar-saldos.test.js` (21), `importar-tratamientos.test.js` (20), `ui-tus-datos.js` (21), `monitoreo.test.js` (12), `cargo-anteriores.test.js` (20), `ui-cargo-anteriores.js` (12), `seed-proveedor.test.js` (5).

## Escritorio estilo Windows (10/12/2026)
- Barra de tareas abajo con botón Inicio (diente DOVA), buscador, anclados (Agenda, Pacientes, Caja, Presupuestos, Informes), ventanas abiertas con indicador verde, campana, estado de la caja, reloj con panel (usuario, clínica, caja, próximo turno) y Salir. En el celular la barra queda arriba y los accesos de todos los días abajo.
- Menú Inicio: todas las funciones como mosaicos con ícono, agrupadas, con buscador sin tildes (deja visibles también las pestañas que coinciden), "Abiertas hace poco" y pie con el usuario. Esc o tocar afuera lo cierra.
- Ventanas: barra de título clara con ícono, minimizar / maximizar / cerrar (cerrar en rojo al pasar el mouse), doble clic maximiza, arrastrar al borde de arriba maximiza y a los costados acopla a media pantalla. Se abren sin tapar los accesos del escritorio y su alto sale del espacio libre real.
- Tema: letra del sistema, tipo oración (sin mayúsculas sostenidas), controles de 4px, ventanas y paneles de 8px con sombra solo en lo que flota, pestañas con subrayado corto verde. Fondo grafito con el contorno del diente DOVA (claro y oscuro). Ingreso como pantalla de bloqueo sobre el mismo fondo. Se sacó la marca de agua repetida del Inicio.
- Pruebas adaptadas al menú Inicio y a la barra abajo: ui-mecanico 40/40, ui-ventanas 46/46, ui-visual 20/20, ui-presupuestos-informes 28/28, seguridad/ui-sesiones 21/21. `sw.js` → dova-v91 (precache de los fondos).


## Botón «Menú» (10/12/2026)
- El botón del diente en la barra de tareas ahora dice «Menú» (antes «Inicio», que se confundía con la pantalla de Inicio). «Inicio» queda solo para volver a esa pantalla. `sw.js` → dova-v92.

## Fondo oscurecido con ventanas y cuadros (10/12/2026)
- Con una ventana a la vista, el escritorio de atrás (Inicio y accesos) se oscurece un poco; al minimizar todo vuelve a la normalidad.
- Con un cuadro abierto (por ejemplo «Nuevo paciente»), se oscurece todo lo demás: las otras ventanas, el escritorio y la barra de tareas; la ventana del cuadro queda adelante. Al cerrarlo vuelve solo. Los cuadros aparecen con un fundido corto (sin animación si el equipo pide menos movimiento).
- Ventana en uso: con una ventana a la vista se oscurece toda la pantalla (escritorio, otras ventanas y barra de tareas, que se aclara al pasar el mouse) y solo queda clara la ventana activa; en oscuro lleva un borde verde suave. La capa no atrapa clics. La barra se oscurece con una capa propia (un `filter` movía sus paneles fijos). `sw.js` → dova-v94.
- `ventanas.js` (`vigilarModales`: avisa a la página principal con `win-modal`/`win-modal-ventana` y marca la ventana `.con-modal`), estilos en `tema-mecanico.css`. `sw.js` → dova-v93. Pruebas: ui-ventanas 46/46, ui-mecanico 40/40.

## Secciones con estilo Windows 11 (13/12/2026)
- Pestañas de cada sección → panel de navegación a la izquierda (como la Configuración de Windows) cuando la ventana es ancha; en ventanas angostas y en el celular quedan arriba. Igual en la ficha del paciente (16 pestañas) y en el menú de Reportes.
- Cuadros como los de Windows: título grande y barra de botones abajo, con los botones del mismo ancho.
- Campos, listas desplegables (flecha propia), botones, enlaces sin subrayado hasta pasar el mouse, listas con fila resaltada, etiquetas redondeadas, selector Día/Semana/Mes/Lista y dentición del odontograma como control segmentado, avisos como notificaciones de Windows (abajo a la derecha, con ícono) y barras de desplazamiento finas.
- Sin mayúsculas sostenidas en ningún título (tablas, Configuración, reportes, buscador, línea de tiempo). La franja de indicadores entra en una fila sin cortar montos.
- `ayudantes.toast` arma el aviso con clases (`.dova-toast`). `sw.js` → dova-v95. Pruebas: ui-mecanico 40/40, ui-ventanas 46/46, ui-visual 18/19 (la que falla mira montos que empiezan con «Gs.» y en la base de prueba de hoy el único movimiento de caja es un egreso).

## Logo nuevo: «dova» con la o abierta (13/12/2026)
- Palabra «dova» en minúscula dibujada a mano con las mismas piezas (aro y trazo iguales; la o con muesca en V y en verde). Ícono: la o abierta sobre verde.
- Aplicado en: ícono de la app y del navegador (PNG regenerados, también los «maskable» y el de iPhone), botón «Menú» de la barra de tareas, pantalla de ingreso (palabra en blanco) y cabecera de la página de DOVA y sus páginas legales. Fondo del escritorio con aros abiertos en lugar del contorno del diente.
- La web pública de cada clínica sigue con el diente como marca genérica (es de la clínica, no de DOVA).
- Arreglo: en los buscadores con lupa (barra de tareas y menú) el texto quedaba debajo del ícono.
- `sw.js` → dova-v96. Pruebas: ui-mecanico 40/40, ui-visual 18/19 (la de Caja depende de los datos de prueba, ver la tanda anterior).

## Plataforma: panel para gestionar las clínicas como clientes (13/12/2026)
- Pestañas: **Resumen** (clínicas activas, en prueba, esperado y cobrado del mes, deuda, quién debe, pruebas que vencen en 7 días, clínicas que no entran hace un mes, clínicas por plan y lo cobrado en los últimos meses), **Clínicas** (búsqueda, filtro Todas/Activas/Con deuda/En prueba/Suspendidas/Demostración y ficha de cada una), **Cobros del mes** (quién pagó y quién falta, con «Anotar pago» de un toque) y **Estado del sistema**.
- Ficha de la clínica: contacto del cliente (con botón de WhatsApp), datos de la clínica, notas internas, uso en números (pacientes, turnos, último ingreso, sesiones abiertas: nunca datos de pacientes), usuarios con rol y último ingreso, soporte (nueva contraseña para el administrador, cerrar todas las sesiones, datos de ejemplo, suspender/reactivar) e historial del panel.
- Período de prueba por clínica: mientras dura no cuenta como deuda.
- Migración 0065. Pruebas: plataforma 37/37, plataforma-clientes 29/29 (nueva), ui-plataforma 15/15.


## Panel de administración: inicio rediseñado (23/12/2026)
- Plataforma → Resumen sigue el diseño que armó Sergio: saludo con la fecha y el estado del sistema, botón «+ Nueva clínica», franja de números (activas, en prueba, esperado, cobrado y deuda), tabla de clínicas ordenada por lo que pide atención (deuda, prueba, sin uso) con «Ver todas», lista «Para hoy» con una fila por clínica y «Ver ficha», planes con barra y cantidad, y cobrado de los últimos meses con el mes en curso resaltado.
- En Plataforma la deuda se marca en ámbar (antes salía verde) y «Sin uso» en gris. Modo claro y oscuro, escritorio y celular verificados. `ui-plataforma` 15/15, `plataforma-clientes` 29/29.


## Celular estilo iOS y tablet estilo iPad (23/12/2026)
- Celular: se aplicó el diseño aprobado en Canva. Barra de pestañas abajo con la activa en verde, títulos grandes, listas agrupadas, campos rellenos, segmentados y cuadros que suben desde abajo; modo claro y oscuro.
- Inicio «Hoy» con franja (turnos, atendidos, caja), tarjeta del próximo turno con «Llegó» y «Llamar»; Pacientes con iniciales y C.I.; ficha con Llamar, WhatsApp, Turno y Cuenta a un toque; Agenda del día como lista con la semana arriba, la hora actual y los huecos libres para dar turno; «Más» con el menú en listas.
- Tablet: menú fijo a la izquierda y cada sección a pantalla completa a la derecha.
- Pruebas: `ui-ventanas` 47/47 (ahora cambia de ventana con la barra de pestañas), `ui-mecanico` 40/40, `ui-plataforma` 15/15, `ui-visual` 18/19 (el que falla depende de los datos de caja del día, ya conocido).


## Panel del dueño al entrar y sin montos (23/12/2026)
- El dueño de DOVA (proveedor) entra directo a Plataforma, abierta y a pantalla completa. Recepción y los administradores de cada clínica siguen entrando a su Inicio.
- El Resumen de Plataforma ya no muestra montos: la franja muestra cantidades (activas, en prueba, con deuda, sin uso, pagos del mes), «Para hoy» los meses de atraso y se quitó el gráfico de cobrado. Los montos quedan en Cobros del mes y en la ficha de cada clínica.
- Pruebas: `ui-ventanas` 50/50 (nuevas: el dueño entra a Plataforma, recepción entra sin ventanas), `ui-plataforma` 15/15.
