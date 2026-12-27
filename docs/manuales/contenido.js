/* Texto de los manuales por rol. Cada sección: { t: título, p: párrafo, pasos: [], img, pie, lista: [[qué, para qué]], nota, ojo }.
   En los textos, **negrita** marca los nombres de botones y secciones tal como aparecen en DOVA.
   Las imágenes están en docs/manuales/img (las saca capturas.js). */

// ---------- Partes comunes ----------
const ingreso = (menu) => [
  { t: 'Entrar a DOVA', img: 'ingreso', pie: 'Pantalla de ingreso.', pasos: [
    'Abrí el enlace de tu clínica en el navegador (Chrome, Edge o Safari). Conviene guardarlo en favoritos.',
    'Escribí tu **Usuario** y tu **Contraseña** y tocá **Ingresar**.',
    'La primera vez, DOVA te pide cambiar la contraseña temporal por una propia, de 8 caracteres o más.',
    'Si aparece el nombre de otra clínica, tocá **Entro a otra clínica** y escribí el código de la tuya.',
  ], nota: 'DOVA pide la contraseña cada vez que se abre y bloquea la pantalla si queda un rato sin uso. Tu usuario es personal: todo lo que se hace queda registrado con tu nombre.' },
  { t: 'Conocer la pantalla', img: menu, pie: 'El menú abierto, con las funciones de este puesto.', lista: [
    ['Menú (abajo a la izquierda)', 'Todas tus funciones. Podés escribir para filtrar.'],
    ['Buscador de la barra', 'Encuentra pacientes, citas y pantallas. También se abre con Ctrl + K.'],
    ['Accesos de la izquierda', 'Lo que más se usa, a un toque.'],
    ['Campana', 'Avisos nuevos. Al tocar uno, se abre lo que corresponde.'],
    ['Salir (abajo a la derecha)', 'Cierra tu sesión. Usalo siempre al terminar el turno.'],
  ], nota: 'Cada función se abre en una ventana: se puede mover, agrandar, minimizar o acoplar a un costado para ver dos a la vez.' },
  { t: 'Aprender haciendo', p: 'En **Menú → Aprender DOVA** hay recorridos cortos sobre las pantallas de verdad, elegidos según tu puesto. Señalan cada botón, explican para qué sirve y terminan con una pregunta. No guardan nada: podés hacerlos las veces que quieras.' },
];
const cierre = (quien, extra = [], esAdmin = false) => [
  { t: 'Tu cuenta y tu celular', p: 'En **Configuración** se elige el modo claro u oscuro, el tamaño de la letra y se cambia la contraseña. Desde ahí también se instala DOVA como aplicación y se activan los avisos en el celular.', pasos: [
    'Para cambiar la contraseña: **Configuración → Seguridad**, escribí la actual y dos veces la nueva.',
    'Para tener DOVA en el celular: abrí el mismo enlace en el teléfono, entrá con tu usuario y seguí **Configuración → Instalar como app**.',
  ] },
  { t: 'Si algo no sale', preguntas: [
    ['Olvidé mi contraseña', esAdmin ? 'Otro administrador puede darte una temporal desde **Usuarios → Nueva contraseña**. Si sos el único, escribí a DOVA: WhatsApp 0982 645 463.' : `Pedile a ${quien} una contraseña temporal. La cambiás al entrar.`],
    ['No encuentro una función que figura en este manual', esAdmin ? 'Depende del plan contratado: fijate en **Configuración → Mi plan**.' : `Puede no estar incluida en el plan de la clínica o en tus permisos. Consultalo con ${quien}.`],
    ['La pantalla pide la contraseña de golpe', 'Se bloqueó por falta de uso. Escribí tu contraseña y seguís donde estabas.'],
    ['Dice que no hay conexión', 'Revisá internet y recargá la página. Antes de repetir algo, fijate si ya había quedado guardado.'],
    ...extra,
  ] },
];

// ---------- Recepción ----------
const agendaRec = (r) => [
  { t: 'La agenda del día', img: `${r}-agenda`, pie: 'Agenda en vista Día: una columna por odontólogo.', p: 'Cada color corresponde a un odontólogo. Arriba se cambia entre **Día**, **Semana**, **Mes** y **Lista**, y se filtra por odontólogo o por estado.', pasos: [
    'Con las flechas pasás de un día a otro; **Hoy** vuelve al día actual.',
    'Tocá un espacio libre para dar un turno a esa hora.',
    'Tocá un turno para ver su detalle y las acciones posibles.',
  ] },
  { t: 'Dar un turno', img: `${r}-nuevo-turno`, chica: 1, pie: 'Formulario de turno nuevo.', pasos: [
    'Tocá **+ Nuevo turno** (o un espacio libre de la agenda).',
    'Buscá al paciente por nombre, apellido o cédula. Si todavía no está cargado, tocá **+ Cargar como paciente nuevo**: con el nombre, el apellido y el teléfono alcanza.',
    'Elegí odontólogo, fecha, hora, duración y, si lo sabés, el tratamiento. Con el tratamiento cargado, el precio pasa solo a la cuenta al atender.',
    'Tocá **Reservar turno**. Si el horario está ocupado o bloqueado, DOVA avisa y no lo guarda.',
  ] },
  { t: 'Confirmar, mover o cancelar un turno', img: `${r}-turno`, chica: 1, pie: 'Detalle de un turno con sus acciones.', lista: [
    ['WhatsApp', 'Abre la conversación con el mensaje ya escrito.'],
    ['Confirmar', 'El paciente avisó que viene.'],
    ['Reprogramar', 'Cambia día, hora u odontólogo sin perder el turno.'],
    ['No asistió', 'Queda en el historial y permite volver a contactarlo.'],
    ['Cancelar turno', 'Libera el horario. Si hay lista de espera, es el momento de ofrecerlo.'],
    ['Atendido', 'Cierra el turno y carga el tratamiento a la cuenta, si no estaba ya en un presupuesto o plan.'],
  ] },
  { t: 'Cuando el paciente llega', img: `${r}-sala`, pie: 'Clínica → Sala de espera.', p: 'En **Inicio**, cada turno de hoy tiene su próximo paso al costado, y al final **Cobrar** con lo que debe. En **Clínica → Sala de espera** están los mismos pasos, con el tiempo de espera de cada uno.', pasos: [
    'Tocá **Llegó** cuando se presenta en recepción. Desde ahí se cuenta la espera.',
    'Tocá **Pasó al sillón** cuando entra al consultorio.',
    'Tocá **Terminó** cuando sale. Si el odontólogo finaliza la consulta, esto se marca solo.',
  ] },
  { t: 'Lista de espera', img: `${r}-espera`, pie: 'Agenda → Lista de espera.', p: 'Son los pacientes que quieren un turno antes. Con **+ Agregar a la lista** se anotan con su odontólogo y preferencia de horario. Cuando se libera un lugar, llamalos y tocá **Dar turno**.' },
  { t: 'Encontrar un buen horario', pasos: [
    'En **Nuevo turno**, elegí paciente, odontólogo y tratamiento, y tocá **Sugerir horarios**.',
    'DOVA propone los horarios libres que no dejan huecos, y explica por qué. Podés pedir solo mañana o solo tarde.',
    'Tocá uno: la fecha y la hora se completan solas.',
  ] },
  { t: 'Llenar huecos y evitar faltas', p: 'En **Agenda → Llenar y confirmar** se ve quién podría faltar en los próximos días, con el motivo, y qué huecos quedaron. Llamá primero a los que figuran arriba. Es una estimación hecha con los turnos pasados de la clínica: sirve para decidir a quién confirmar, no para cancelar un turno.' },
];
const pacientesRec = (r) => [
  { t: 'Registrar y buscar pacientes', img: `${r}-pacientes`, pie: 'Listado de pacientes.', pasos: [
    'En **Pacientes**, buscá primero por nombre, cédula o teléfono, para no cargarlo dos veces.',
    'Si no está, tocá **+ Nuevo paciente** y completá nombre, apellido, cédula y teléfono.',
    'Tocá el **nombre** para abrir la ficha y completar el resto: fecha de nacimiento, dirección, contacto de emergencia, RUC.',
  ], nota: 'Un teléfono bien cargado es lo que hace que funcionen los recordatorios y los avisos.' },
  { t: 'La ficha del paciente', img: `${r}-ficha`, pie: 'Ficha del paciente. Las alertas médicas aparecen siempre arriba.', p: 'Reúne todo lo del paciente en pestañas: turnos, documentos, consentimientos, pagos, controles y estado de cuenta. La franja roja muestra alergias y cuidados que hay que respetar antes de atender.' },
];
const plataRec = (r) => [
  { t: 'Abrir la caja', img: `${r}-caja`, pie: 'Caja del día con sus movimientos.', pasos: [
    'Al empezar el día, entrá en **Caja**, escribí el efectivo que hay en el cajón y tocá **Abrir caja**.',
    'Los cobros a pacientes entran solos. No hace falta cargarlos dos veces.',
    'Usá **+ Ingreso** y **− Egreso** para otros movimientos (por ejemplo, una compra de limpieza) y **Devolución** si se devuelve dinero a un paciente.',
  ], nota: 'Si se cobró con la caja cerrada, esos cobros se suman al abrirla.' },
  { t: 'Cobrar a un paciente', img: `${r}-cobro`, chica: 1, pie: 'Registrar un cobro.', pasos: [
    'En la ficha, entrá en **Pagos y presupuestos** y tocá **+ Registrar cobro**.',
    'DOVA propone lo que el paciente debe hoy. Dejalo o escribí otro monto, y elegí el medio de pago.',
    'Si paga una cuota, elegila en **Aplicar a una cuota**: queda marcada como pagada.',
    'Dejá tildado **Generar factura** si corresponde y completá RUC y razón social si los pide.',
    'Tocá **Registrar cobro**. El **Recibo PDF** queda disponible en la lista de cobros.',
  ] },
  { t: 'Presupuestos y cuotas', img: `${r}-presupuesto`, pie: 'Nuevo presupuesto.', pasos: [
    'En **Presupuestos**, tocá **+ Nuevo presupuesto**, elegí al paciente (tiene que tener cédula) y agregá los tratamientos.',
    'Revisá descuento y fecha de validez, y guardá. Se puede entregar en PDF.',
    'Cuando el paciente responde, marcalo como aceptado o rechazado.',
    'Si paga en partes, tocá **Financiar en cuotas** desde su ficha: se cargan la entrega y los vencimientos, y DOVA avisa cuando corresponde cobrar.',
    'Si el plan se cargó mal, abrí **Planes de pago** en su ficha y tocá **Anular plan**: lo ya pagado queda registrado y podés armar otro por lo que falta.',
  ] },
  { t: 'Emitir una factura', img: `${r}-factura`, pie: 'Facturación → Nueva factura.', pasos: [
    'Entrá en **Facturación → + Nueva factura** y elegí al paciente.',
    'Revisá nombre o razón social, C.I. o RUC, condición y método de pago.',
    'Agregá los conceptos con su precio e IVA y tocá **Emitir factura**.',
    'Desde **Facturas** se busca, se ve en PDF y se imprime en hoja A4 o en ticket.',
  ], nota: 'El aviso de arriba indica si es un comprobante interno o una factura electrónica: depende de cómo esté configurada la clínica.' },
  { t: 'Cerrar la caja', img: `${r}-cerrar-caja`, chica: 1, pie: 'Cierre de caja.', pasos: [
    'Contá el efectivo del cajón y tocá **Cerrar caja**.',
    'Escribí lo contado. DOVA lo compara con lo que debería haber; transferencias, tarjetas y QR no se cuentan.',
    'Si hay diferencia, escribí el motivo. El cierre queda guardado en **Cierres anteriores**.',
  ] },
];
const seguimientoRec = (r) => [
  { t: 'Recordar los turnos de mañana', img: `${r}-recordatorios`, pie: 'Seguimiento → Recordatorios de turnos.', pasos: [
    'Entrá en **Seguimiento → Recordatorios de turnos** y elegí el día.',
    'Tocá **Mandar por mi WhatsApp** en cada paciente: el mensaje sale escrito, con un enlace para confirmar.',
    'Cuando el paciente responde desde el enlace, la confirmación se marca sola. Si avisa por otro medio, tocá **Confirmó**.',
  ], nota: 'Si la clínica conectó WhatsApp Business, estos mensajes salen solos.' },
  { t: 'A quién hay que llamar', img: `${r}-contactar`, pie: 'Seguimiento → Para contactar.', p: 'La sección junta a los pacientes que necesitan un llamado: saldo pendiente, inasistencias, controles vencidos, tratamientos sin turno y presupuestos sin respuesta. Después de contactarlos, tocá **Gestionar** y anotá qué contestaron.' },
  { t: 'Quién debe y avisos de cobro', img: `${r}-deuda`, pie: 'Finanzas → Quién debe.', p: 'En **Finanzas → Quién debe** se ve lo vencido, por antigüedad. En **Avisos de cobro** están las cuotas y atenciones para avisar hoy, con el mensaje de WhatsApp listo.', nota: 'La columna «A vencer» todavía no es deuda: no corresponde reclamarla.' },
  { t: 'Lo que llega por la página web', img: `${r}-web`, pie: 'Página web → Lo que llegó.', p: 'Los turnos y consultas que los pacientes hacen por internet aparecen en **Página web → Lo que llegó**, con un aviso en la campana. En **Pagos para revisar** se controlan los comprobantes de transferencia que suben.' },
  { t: 'Bloquear días y horarios', img: `${r}-bloqueos`, pie: 'Clínica → Sillones y días bloqueados.', p: 'Para feriados, vacaciones o reuniones, cargá el bloqueo en **Clínica → Sillones y días bloqueados**. Se puede bloquear a un odontólogo o a toda la clínica: nadie podrá dar turnos en ese horario.' },
  { t: 'Contestar WhatsApp', pasos: [
    'Entrá en **WhatsApp** y empezá por **Sin contestar**.',
    'Al abrir una conversación se ve todo lo que se habló, también los recordatorios automáticos.',
    'Podés tomarla, pasarla a un compañero, vincularla con la ficha o guardarla como interesado.',
  ], nota: 'Funciona cuando la clínica tiene conectado WhatsApp Business. Se puede escribir libremente hasta 24 horas después del último mensaje del paciente.' },
  { t: 'Interesados', p: 'En **Interesados** queda quien preguntó y todavía no es paciente: por dónde llegó, qué busca y cuándo volver a llamarlo. Las consultas de la página web entran solas. Cuando decide venir, tocá el paso a paciente: se crea su ficha y queda de dónde vino.' },
  { t: 'Cuando alguien promete pagar', p: 'En **Finanzas → Quién debe**, tocá **Compromiso** y anotá la fecha y el monto. Hasta ese día DOVA no le manda avisos de cobro. Si paga, el compromiso se da por cumplido solo; si no, aparece como vencido en **Compromisos de pago**.' },
  { t: 'Cómo siguen los pacientes', p: 'Después de una cirugía o una extracción, el paciente puede contar cómo está desde su celular. Las respuestas llegan a **Seguimiento → Cómo siguen los pacientes**.', ojo: 'Si una dice **Llamar ya**, llamá en el momento y avisale al odontólogo. La decisión clínica es siempre del profesional.' },
];

// ---------- Clínico (odontólogo) ----------
const clinico = (r) => [
  { t: 'La consulta, paso a paso', img: 'odontologo-consulta', pie: 'Pantalla de consulta, con los datos importantes a la izquierda.', pasos: [
    'Tocá **Iniciar consulta** desde tu día, desde el turno o desde la ficha.',
    'Leé las **alertas médicas**: alergias, enfermedades y medicación.',
    'Completá motivo, anamnesis, diagnóstico, piezas tratadas, procedimientos y evolución. Se guarda solo mientras escribís. Si se corta internet, lo escrito queda en pantalla y se guarda cuando vuelve: no cierres la ventana.',
    'Agregá las indicaciones para el paciente; hay textos sugeridos.',
    'Desde los accesos rápidos se abre el odontograma, una receta, un estudio, un consentimiento o el presupuesto sin salir de la consulta.',
    'Tocá **Finalizar consulta** y confirmá con **Finalizar y firmar**. El turno queda como atendido.',
  ], ojo: 'Una consulta firmada no se modifica. Si hay que corregir algo, se agrega una enmienda con su motivo y quedan las dos versiones.' },
  { t: 'Odontograma', img: 'odontologo-odontograma', pie: 'Odontograma de la ficha.', pasos: [
    'Tocá una pieza y marcá su estado: en toda la pieza, en la raíz o en cada cara.',
    'Elegí **Permanente**, **Temporal** o **Mixta** según el paciente.',
    'Con **Fecha** se ve cómo estaba la boca en otro momento. **Imprimir** arma una hoja para entregar.',
  ] },
  { t: 'Presupuesto desde el odontograma', img: 'odontologo-presu-odo', pie: 'Selección de piezas para presupuestar.', pasos: [
    'Tocá **Armar presupuesto desde el odontograma** y después **Marcar las piezas con hallazgos**, o elegilas a mano.',
    'Asigná un tratamiento a cada pieza; el precio sale de la lista de la clínica.',
    'Guardá. Recepción ya lo puede imprimir, cobrar o financiar en cuotas.',
  ] },
  { t: 'Historial clínico', img: 'odontologo-historial', pie: 'Línea de tiempo del paciente.', p: 'Muestra todas las atenciones en orden. **+ Nueva evolución** sirve para anotar algo fuera de una consulta. En **Documentos** se descarga la historia clínica completa en PDF.' },
  { t: 'Alergias, medicación y cuestionario de salud', img: 'odontologo-salud', pie: 'Pestaña Salud.', p: 'Lo que se carga acá aparece como alerta en toda DOVA. El **cuestionario de salud** conviene completarlo en la primera visita y actualizarlo una vez por año.', nota: '**Verificar** compara un medicamento con las alergias, enfermedades y medicación cargadas. Es una ayuda: no reemplaza el criterio profesional.' },
  { t: 'Recetas', img: 'odontologo-receta', pie: 'Nueva receta.', pasos: [
    'En **Recetas**, tocá **+ Nueva receta** y completá medicamento, concentración, dosis, frecuencia y duración.',
    'Con **+ Otro medicamento** se agregan más.',
    'Tocá **Emitir receta**. Se imprime o se comparte en PDF. Una receta emitida no se edita: se anula y se hace otra.',
  ] },
  { t: 'Radiografías, fotos y estudios', img: 'odontologo-fotos', pie: 'Carga de un estudio.', p: 'Se aceptan imágenes, PDF y archivos DICOM. El visor permite acercar, cambiar el contraste y medir. Las fotos se clasifican por categoría y se pueden comparar una al lado de la otra.' },
  { t: 'Consentimientos', img: 'odontologo-consent', chica: 1, pie: 'Nuevo consentimiento.', pasos: [
    'En **Consentimientos**, tocá **+ Nuevo consentimiento** y elegí la plantilla del procedimiento.',
    'Ajustá el texto si hace falta y guardá.',
    'Tocá **Firmar en tablet** y entregale el dispositivo al paciente, que firma con el dedo.',
  ], ojo: 'Una vez firmado queda protegido: nadie lo puede cambiar ni borrar.' },
  { t: 'Periodoncia y especialidades', img: 'odontologo-esp', pie: 'Pestaña Especialidades.', p: 'La pestaña **Periodoncia** guarda periodontogramas y exámenes básicos, y compara uno con otro. En **Especialidades** hay registros propios para implantes, endodoncia, ortodoncia, prevención, evaluaciones, biopsias, anestesia y laboratorio.' },
  { t: 'Controles y pacientes en seguimiento', img: 'odontologo-recordatorios', pie: 'Seguimiento → Recordatorios de turnos.', p: 'En **Seguimiento** están los controles periódicos, los controles después de un tratamiento, las piezas en observación, los tratamientos sin turno y las biopsias que esperan resultado.' },
  { t: 'Dictar la consulta', pasos: [
    'En la consulta, tocá **Dictar**. Si la clínica habilitó la voz, tocá **Hablar**; si no, escribí o usá el dictado de tu teclado.',
    'Nombrá cada parte y contá lo que sigue: «motivo de consulta… diagnóstico… procedimiento… próximo paso…». Hacé una pausa antes de cada una.',
    'Tocá **Organizar**. DOVA reparte lo que dijiste, avisa si falta algo y marca una medicación sin dosis o una pieza que no existe.',
    'Corregí lo que haga falta y tocá **Sumar a la consulta**. Queda como borrador hasta que la firmes.',
  ], ojo: 'DOVA no agrega diagnósticos ni medicamentos: solo ordena tus palabras. El aviso de alergia compara nombres; no reconoce medicamentos de la misma familia.' },
  { t: 'Cómo siguen tus pacientes', p: 'En **Seguimiento → Cómo siguen los pacientes** están las respuestas después de una cirugía o una extracción. Las que necesitan atención van primero. Al revisar una, anotá qué se hizo.' },
];

// ---------- Gestión (gerente y administrador) ----------
const gestion = (r) => [
  { t: 'Usuarios del equipo', img: `${r}-usuarios`, pie: 'Usuarios.', pasos: [
    'En **Usuarios**, tocá **+ Nuevo usuario**. Escribí nombre, usuario, una contraseña temporal y el rol.',
    'Si la persona atiende pacientes, elegí su nombre en **Odontólogo vinculado**.',
    'Pasale el enlace de la clínica, el usuario y la contraseña temporal. DOVA le pide cambiarla al entrar.',
    'Si alguien olvidó la contraseña, tocá **Nueva contraseña**. Si deja de trabajar, tocá **Eliminar**: pierde el acceso en el momento y su historial se conserva.',
  ], ojo: 'Un usuario por persona. Con usuarios compartidos no se puede saber quién hizo cada cosa.' },
  { t: 'Qué puede hacer cada rol', img: `${r}-roles`, pie: 'Usuarios → Roles y permisos.', lista: [
    ['Administrador', 'Todo, incluso manejar a otros administradores.'],
    ['Gerente', 'Todo lo de la clínica. Puede ser también odontólogo.'],
    ['Odontólogo', 'La parte clínica, presupuestos y sus propios números.'],
    ['Recepción', 'Agenda, pacientes, cobros, caja, facturas y seguimiento.'],
    ['Asistente', 'Agenda y stock para consultar; esterilización, laboratorio y equipos.'],
    ['Soporte técnico', 'Los pedidos de ayuda del equipo. No ve pacientes.'],
  ], nota: 'En **Editar permisos** se ajusta un rol completo. Para una sola persona, usá **Permisos** en su fila. Con **+ Nuevo rol** se crea uno a medida.' },
  { t: 'Tratamientos y precios', img: `${r}-catalogo`, pie: 'Tratamientos → Tratamientos y precios.', pasos: [
    'Para empezar, tocá **Lista sugerida**: trae los tratamientos más comunes y solo hay que escribir el precio de los que hacen. Si ya tenés tu lista, usá **Importar desde Excel**; para uno suelto, **+ Nuevo tratamiento**.',
    'Para un aumento general, tocá **Actualizar precios**: elegí porcentaje o monto, a qué categoría, el redondeo y si es ahora o desde una fecha.',
    'Antes de aplicar se ven los precios nuevos uno por uno. Desde **Historial de precios** se puede deshacer.',
  ], nota: 'Los presupuestos y cuotas ya hechos conservan su precio.' },
  { t: 'Odontólogos: horario, comisión y reemplazos', img: `${r}-pasar`, chica: 1, pie: 'Pasar turnos de un odontólogo a otro.', pasos: [
    'En **Tratamientos → Odontólogos** se cargan especialidad, contacto, porcentaje de comisión y **Horario**. El horario define qué turnos ofrece la página web.',
    'Si un odontólogo falta, toma licencia o se va, tocá **Pasar turnos** y elegí las fechas.',
    'DOVA propone quién está libre a la misma hora. Revisá, confirmá y avisá a cada paciente con el mensaje de WhatsApp que queda listo.',
  ] },
  { t: 'Inventario', img: `${r}-inventario`, pie: 'Inventario → Insumos. En rojo, lo que está bajo el mínimo.', pasos: [
    'Cargá cada insumo con su stock mínimo. Lo que falta aparece en Inicio.',
    'Cada compra se carga en **Registrar compra**, con lote y vencimiento: el stock sube solo.',
    'En **Kits por tratamiento** se indica cuánto se gasta en cada atención. Al atender, DOVA lo descuenta.',
    '**Consumo** muestra el gasto por mes y para cuántos días alcanza lo que queda.',
  ] },
  { t: 'Comisiones', img: `${r}-comisiones`, pie: 'Finanzas → Comisiones.', p: 'Se calculan sobre los trabajos realizados en el período, según el porcentaje de cada odontólogo. **Detalle** muestra de dónde sale cada monto. Al pagar, tocá **Registrar pago de comisión** y queda como liquidación.' },
  { t: 'Rentabilidad y metas', img: `${r}-rentabilidad`, pie: 'Finanzas → Rentabilidad.', p: '**Rentabilidad** resta insumos, laboratorio y comisión a cada tratamiento, para ver qué deja realmente. En **Metas** se fija un objetivo por mes y se sigue el avance.' },
  { t: 'Informes', img: `${r}-informes`, pie: 'Informes → Del mes.', p: 'Resumen del día, la semana, el mes o el año, comparado con el período anterior: cobrado, facturado, atendidos, ausencias y tratamientos más realizados. Se imprime o se descarga. En **Estadísticas** hay más indicadores.' },
  { t: 'Cerrar meses', img: `${r}-cierre`, pie: 'Finanzas → Cerrar meses.', p: 'Al cerrar un mes, nadie puede cambiar cobros ni ajustes de esas fechas. Hacelo cuando el contador ya tiene los números. En la misma pantalla se decide si el tratamiento atendido se carga solo a la cuenta del paciente.' },
  { t: 'Datos de facturación', img: `${r}-faccfg`, pie: 'Facturación → Configuración.', p: 'Acá se cargan RUC, razón social, timbrado, numeración, logo y métodos de pago. También la factura electrónica (SIFEN): hace falta el certificado digital y el código de seguridad de la DNIT. Anular facturas y hacer notas de crédito se hace desde el detalle de cada factura.', ojo: 'Mientras no se active la factura electrónica, lo que emite DOVA es un comprobante interno y no reemplaza a la factura legal.' },
  { t: 'Página web de la clínica', img: `${r}-webcfg`, pie: 'Página web → Configurar la página.', p: 'Cada clínica tiene su propia dirección, que figura arriba en esta sección: es la que se comparte con los pacientes. Acá se elige si pueden reservar solos, con qué horarios y con cuánta anticipación, y los textos y fotos que se muestran.' },
  { t: 'Mensajes automáticos', img: `${r}-cfg-mensajes`, pie: 'Configuración → Mensajes automáticos.', p: 'Se enciende uno por uno: turnos liberados, controles, encuesta después de la atención e indicaciones. Cada uno muestra el texto que recibe el paciente. Necesitan WhatsApp Business conectado; sin eso, los mensajes se mandan a mano con un toque.' },
  { t: 'Resumen del día', img: `${r}-cfg-resumen`, pie: 'Configuración → Resumen del día.', p: 'Al terminar la jornada, DOVA puede mandarte por correo o WhatsApp lo cobrado, los atendidos, las ausencias y lo que quedó pendiente. Con **Ver el de hoy** se prueba antes de activarlo.' },
  { t: 'Historial de cambios', img: `${r}-auditoria`, pie: 'Historial de cambios.', p: 'Registra quién hizo qué y cuándo: ingresos, cobros, anulaciones, cambios de precio y de permisos. No se puede borrar ni editar. Sirve para aclarar una diferencia o revisar un acceso.' },
  { t: 'Copia de tus datos', img: `${r}-cfg-datos`, pie: 'Configuración → Tus datos.', p: '**Descargar todos los datos (Excel)** baja la información de la clínica, con una hoja por tema. Contiene datos de salud: guardala en un lugar seguro y no la mandes por chat.' },
  { t: 'Dar acceso al soporte de DOVA', img: `${r}-cfg-soporte`, pie: 'Configuración → Acceso de soporte.', p: 'DOVA no puede entrar a tu clínica sin permiso. Si necesitás ayuda, elegí por cuánto tiempo habilitás el acceso. Podés cortarlo en cualquier momento y todo lo que haga el soporte queda en el historial.' },
  { t: 'Panel del dueño y calidad clínica', p: '**Informes → Panel del dueño** muestra el mes hasta hoy comparado con los mismos días del anterior, y qué conviene mirar, con un botón que lleva a resolverlo. **Calidad clínica** cuenta historias sin escribir, consentimientos sin firmar y controles vencidos, con la lista de casos.' },
  { t: 'Conciliar con el banco', pasos: [
    'Descargá el extracto de tu banco en Excel o CSV.',
    'En **Finanzas → Conciliación bancaria**, cargalo. DOVA muestra a qué cobro corresponde cada movimiento.',
    'Confirmá los que están claros y resolvé el resto a mano. Si entró plata que no se había cargado, se registra el cobro desde ahí.',
  ] },
  { t: 'Pedir insumos', pasos: [
    'En **Inventario → Qué comprar** se ve para cuántos días alcanza cada insumo, según lo que se usó y los turnos agendados.',
    'Marcá lo que haga falta y armá la orden. Quien tiene permiso la aprueba en **Órdenes de compra**.',
    'Cuando llega, tocá **Recibir** y cargá lo que vino de verdad, con lote y vencimiento. Recién ahí entra al stock; lo que falta queda pendiente.',
  ] },
  { t: 'Automatizaciones', pasos: [
    'En **Automatizaciones**, elegí un modelo o tocá **+ Nueva regla**: cuándo pasa, solo si se cumple algo, y qué hacer (una tarea, un aviso al equipo o un correo al paciente).',
    'Tocá **Probar** para ver cuántas veces se habría disparado en los últimos 30 días. No hace nada.',
    'Guardala y tocá **Encender**. En **Qué hizo** queda cada acción, y se puede reintentar la que falló.',
  ], nota: 'Una regla solo actúa sobre lo que pasa desde que se enciende.' },
  { t: 'Sucursales', pasos: [
    'Si la clínica abre otro local, agregalo en **Sucursales**. Todo lo cargado hasta ese día queda en el que ya funcionaba.',
    'Indicá **Dónde atiende cada uno** y **Quién trabaja en cada una**, y cargá los sillones de la nueva.',
    'Arriba se elige en cuál se está trabajando. La agenda, la caja y el stock son de cada una; los pacientes, de toda la clínica.',
    'También cambian **Informes**, **Seguimiento** y **Quién debe**: muestran lo de esa sucursal, y para lo que es del paciente, a quienes se atendieron ahí la última vez. Con **Todas las sucursales** se ve el total. El Panel del dueño siempre es de toda la clínica.',
    'Con **Trasladar insumos** se pasa stock de una a otra. **Comparar** muestra los números de cada una y el total.',
  ] },
  { t: 'Pedidos sobre datos personales', p: 'Un paciente puede pedir una copia de sus datos, corregirlos, que se eliminen o no recibir mensajes. Los pedidos llegan a **Privacidad → Pedidos**, con la fecha límite para responder. En **Quién abrió cada ficha** se ve qué usuario la consultó y cuándo.', nota: 'DOVA no elimina a quien tiene historia clínica o cobros: hay que conservarlos.' },
  { t: 'Conectar otros sistemas', p: 'En **Integraciones** se crea una clave para que otro programa lea o cargue datos, por ejemplo el del contador. Marcá solo los permisos que necesita y guardá la clave: se muestra una sola vez. Se puede dar de baja en cualquier momento. Los datos clínicos no se comparten por esta vía.' },
];

const grupo = (titulo, secciones) => ({ grupo: titulo, secciones });

module.exports = {
  recepcion: {
    titulo: 'Recepción', bajada: 'Agenda, pacientes, cobros, caja y seguimiento.',
    dia: [['Al llegar', 'Abrir la caja y revisar los turnos sin confirmar.'], ['Durante el día', 'Marcar llegadas, dar turnos, cobrar y facturar.'], ['A la tarde', 'Mandar los recordatorios de mañana y contactar a quienes figuran en Seguimiento.'], ['Al cerrar', 'Contar el efectivo, cerrar la caja y salir.']],
    noPuede: ['Ver la historia clínica, el odontograma y las recetas.', 'Anular cobros o facturas.', 'Cambiar precios, usuarios o la configuración de la clínica.'],
    noPuedeNota: 'Si hace falta, lo hace el administrador o el gerente.',
    grupos: [grupo('Primeros pasos', ingreso('recepcion-menu')), grupo('Turnos', agendaRec('recepcion')), grupo('Pacientes', pacientesRec('recepcion')), grupo('Cobros y caja', plataRec('recepcion')), grupo('Seguimiento', seguimientoRec('recepcion')),
      grupo('Ayuda', cierre('tu administrador o gerente', [['Cobré mal un pago', 'No lo cargues de nuevo. Pedile al administrador o gerente que lo anule con su motivo y después registralo bien.'], ['No me deja dar un turno', 'El odontólogo o el sillón ya están ocupados, o el horario está bloqueado. El aviso dice cuál es el motivo.'], ['No me deja guardar un presupuesto', 'Falta la cédula del paciente o al menos un tratamiento.']]))],
  },
  odontologo: {
    titulo: 'Odontólogo', bajada: 'Tu día, la consulta, la ficha clínica y tus números.',
    dia: [['Antes de empezar', 'Revisar Mi día: quién viene y qué hay que tener en cuenta.'], ['Con cada paciente', 'Leer las alertas, iniciar la consulta, registrar y firmar.'], ['Al terminar cada consulta', 'Dejar dado el próximo turno.'], ['Al final del día', 'Revisar Mis pendientes: evoluciones sin firmar y presupuestos sin respuesta.']],
    noPuede: ['Reprogramar o cancelar turnos: eso lo hace recepción.', 'Registrar cobros, abrir la caja o emitir facturas.', 'Cambiar precios, usuarios o la configuración de la clínica.'],
    noPuedeNota: 'Podés ver la agenda de todos los odontólogos y dar turnos nuevos. De la facturación ves solo la de tus pacientes, y de las comisiones, solo las tuyas.',
    grupos: [grupo('Primeros pasos', ingreso('odontologo-menu')),
      grupo('Tu día', [
        { t: 'Mi día', img: 'odontologo-inicio', pie: 'Inicio del odontólogo.', p: 'Muestra tus pacientes de hoy y de mañana en orden, con lo que hay que tener en cuenta de cada uno: alergias, trabajos de laboratorio que no llegaron o cuestionario de salud sin completar.', pasos: ['Tocá el nombre para abrir la ficha.', 'Tocá **Iniciar consulta** cuando el paciente pasa al sillón.', 'En **Mis pendientes** quedan las evoluciones sin firmar y los presupuestos sin aceptar.'] },
        { t: 'Agenda', img: 'odontologo-agenda', pie: 'Agenda de la clínica.', p: 'Filtrá por tu nombre para ver solo tus turnos. Con **+ Nuevo turno** le das el próximo turno al paciente.' },
        { t: 'La ficha del paciente', img: 'odontologo-ficha', pie: 'Resumen de la ficha.', p: 'El resumen junta la última visita, el próximo turno, las faltas, las alergias y los planes en curso. El resto está en las pestañas de la izquierda.' },
      ]), grupo('Atender', clinico('odontologo')),
      grupo('Tus números', [
        { t: 'Comisiones', img: 'odontologo-comisiones', pie: 'Finanzas → Comisiones.', p: 'Elegí las fechas y tocá **Calcular**. Muestra tus trabajos realizados y tu comisión. **Detalle** los lista uno por uno, para comparar con lo que se te paga.' },
        { t: 'Ortodoncia', img: 'odontologo-ortodoncia', pie: 'Tablero de ortodoncia.', p: 'Reúne los casos en tratamiento, los controles atrasados y las cuotas vencidas. Los casos se crean desde la ficha, en **Especialidades → Ortodoncia**. Con **Cuotas** se arma el plan mensual: desde ahí el paciente figura debiendo el honorario, y se cobra cuota por cuota. Si el honorario ya está en un presupuesto aceptado, elegilo en ese cuadro para no cobrarlo dos veces. La entrega inicial se registra como un cobro común.' },
      ]),
      grupo('Ayuda', cierre('tu administrador o gerente', [['Firmé una consulta con un error', 'Abrila desde el historial y agregá una enmienda con el motivo.'], ['No aparecen mis pacientes en Inicio', 'Tu usuario no está vinculado a tu nombre de odontólogo. Lo corrige el administrador o el gerente en Usuarios.']]))],
  },
  asistente: {
    titulo: 'Asistente', bajada: 'Sala de espera, esterilización, laboratorio, equipos e insumos.',
    dia: [['Al llegar', 'Marcar la entrada y revisar las alertas del día.'], ['Entre pacientes', 'Consultar la sala de espera y registrar los ciclos de esterilización.'], ['Durante la semana', 'Seguir los trabajos de laboratorio y los vencimientos de insumos.'], ['Al irse', 'Marcar la salida y cerrar la sesión.']],
    noPuede: ['Dar, mover o cancelar turnos: los ve, pero los maneja recepción.', 'Cargar compras o corregir el stock.', 'Ver la historia clínica, el odontograma, los pagos o la caja.'],
    noPuedeNota: 'Si tu puesto necesita algo más, el administrador o el gerente puede sumarte el permiso.',
    grupos: [grupo('Primeros pasos', ingreso('asistente-menu')),
      grupo('El día', [
        { t: 'Marcar entrada y salida', img: 'asistente-fichaje', pie: 'Clínica → Asistencia del personal.', p: 'Tocá **Marcar entrada** al llegar y **Marcar salida** al irte. Con **Ver horas** se consultan las de un período.' },
        { t: 'Turnos y sala de espera', img: 'asistente-sala', pie: 'Clínica → Sala de espera.', p: 'Muestra quién está esperando, hace cuánto y en qué sillón está cada paciente. Sirve para tener el consultorio listo antes de que pase.' },
        { t: 'Ver los cuidados de un paciente', img: 'asistente-salud', pie: 'Ficha → Salud.', p: 'En **Pacientes**, tocá el nombre: la franja roja y la pestaña **Salud** muestran alergias, medicación y enfermedades. Revisalo antes de preparar la bandeja.', ojo: 'Si el paciente comenta una alergia o un remedio que no figura, avisale al odontólogo antes de la atención.' },
      ]),
      grupo('Esterilización', [
        { t: 'Registrar un ciclo', img: 'asistente-ciclo', chica: 1, pie: 'Nuevo ciclo de esterilización.', pasos: [
          'Entrá en **Clínica → Esterilización** y tocá **+ Registrar ciclo**.',
          'Escribí el número de ciclo y elegí el equipo y el método.',
          'Copiá temperatura, presión y duración de lo que marcó el equipo.',
          'Indicá el resultado de cada indicador: químico, biológico y Bowie-Dick. «Na» significa que no se usó.',
          'Guardá y, en **Paquetes**, cargá los códigos de lo que salió de ese ciclo.',
        ], ojo: 'Si un indicador falla, el ciclo queda rechazado y sus paquetes no se pueden usar. Si el biológico está pendiente, espera en cuarentena hasta cargar el resultado.' },
        { t: 'Usar un paquete en un paciente', img: 'asistente-ester', pie: 'Clínica → Esterilización.', p: 'Escaneá o escribí el código del paquete, indicá el paciente y tocá **Registrar uso**. Así queda anotado qué ciclo se usó con cada persona. DOVA no permite usar paquetes vencidos, rechazados o ya usados.' },
      ]),
      grupo('Laboratorio, equipos e insumos', [
        { t: 'Trabajos de laboratorio', img: 'asistente-lab', pie: 'Clínica → Laboratorio.', pasos: ['Cada trabajo muestra laboratorio, entrega estimada y el turno para colocarlo.', 'Cuando llega, tocá **Editar** y pasalo a recibido; una vez revisado, a controlado.', '**Orden** imprime la hoja para el laboratorio y **Archivos** guarda fotos o escaneos.'], nota: 'Los atrasados se marcan en rojo. Si el paciente tiene turno antes de que llegue, avisá a recepción.' },
        { t: 'Equipos y mantenimiento', img: 'asistente-equipos', pie: 'Clínica → Equipos.', p: 'Con **+ Nuevo** se carga cada equipo y cada cuánto se revisa. Después de un servicio, registralo en **Mantenimientos**: DOVA calcula la próxima fecha.' },
        { t: 'Alertas', img: 'asistente-alertas', pie: 'Clínica → Alertas.', p: 'Junta lo que hay que atender: mantenimientos y garantías por vencer, controles biológicos sin resultado, paquetes por vencer e insumos bajos o por vencer.' },
        { t: 'Pedir lo que falta', p: 'En **Inventario → Órdenes de compra**, tocá **+ Pedir insumos** y anotá qué hace falta y cuánto. El pedido le llega a quien aprueba las compras.' },
        { t: 'Consultar el stock', img: 'asistente-inventario', pie: 'Inventario → Insumos.', p: 'En **Inventario** se ve cuánto hay de cada cosa. **Por vencer** ordena los lotes por fecha: usá primero los que vencen antes. Avisá al gerente o administrador lo que está bajo el mínimo.' },
      ]),
      grupo('Ayuda', cierre('tu administrador o gerente', [['Me olvidé de marcar la entrada o la salida', 'Avisá el mismo día al administrador o gerente, para que quede aclarado.'], ['No me deja usar un paquete', 'El aviso dice el motivo: vencido, ya usado o de un ciclo sin liberar. En cualquier caso, hay que reprocesarlo.']]))],
  },
  soporte: {
    titulo: 'Soporte técnico', bajada: 'Pedidos de ayuda del equipo.',
    dia: [['Al empezar', 'Revisar los pedidos nuevos.'], ['Con cada pedido', 'Tomarlo, responder y dejar el estado al día.'], ['Al terminar', 'Pasar a resuelto lo que se solucionó, con una explicación corta.']],
    noPuede: ['Ver pacientes, agenda, caja o cualquier dato clínico o económico.', 'Crear usuarios o cambiar contraseñas.', 'Cambiar la configuración de la clínica.'],
    noPuedeNota: 'Es a propósito: este rol sirve para una persona de confianza en lo técnico que no necesita ver datos de pacientes. Es distinto del soporte de DOVA, que entra solo con permiso de la clínica.',
    grupos: [grupo('Primeros pasos', ingreso('helpdesk-menu')),
      grupo('Los pedidos', [
        { t: 'Ver los pedidos', img: 'helpdesk-lista', pie: 'Ayuda técnica.', p: 'En **Ayuda técnica** están todos los pedidos de la clínica, con quién lo pidió, quién lo atiende y su estado. Cada pedido nuevo también llega a la campana.', lista: [['Nuevo', 'Nadie lo tomó todavía.'], ['Abierto', 'Alguien lo está atendiendo.'], ['En espera', 'Falta una respuesta o un tercero (por ejemplo, el técnico de la impresora).'], ['Resuelto', 'Terminado. La persona que lo pidió recibe un aviso.']] },
        { t: 'Atender un pedido', img: 'helpdesk-detalle', chica: 1, pie: 'Detalle de un pedido.', pasos: ['Tocá **Ver** y leé qué pasó.', 'Tocá **Lo atiendo yo** para que el resto sepa que está en curso.', 'Escribí la respuesta, elegí el estado y tocá **Guardar**. La persona recibe un aviso.', 'Cuando quede solucionado, pasalo a **Resuelto** y contá en una línea qué se hizo.'], ojo: 'Nunca pidas ni aceptes contraseñas en un pedido. Si alguien no puede entrar, el administrador o el gerente le da una temporal.' },
        { t: 'Cargar un pedido', img: 'helpdesk-pedido', chica: 1, pie: 'Pedir ayuda técnica.', p: 'Con **+ Pedir ayuda** se anota un problema que alguien contó en persona. Un buen título dice qué falla y dónde; en la descripción, qué estaba haciendo y qué mensaje apareció.' },
      ]),
      grupo('Revisión rápida', [{ t: 'Problemas más comunes', preguntas: [
        ['No imprime', 'Revisá que la impresora esté encendida y sea la predeterminada. Probá con **Ver PDF** e imprimir desde ahí: si el PDF sale bien, el problema es de la impresora.'],
        ['DOVA no carga', 'Probá otra página: si tampoco abre, es internet. Si solo falla DOVA, recargá con Ctrl + F5 y probá en otro navegador.'],
        ['No llegan los avisos al celular', 'Hay que instalar DOVA en el teléfono y activar los avisos en Configuración. En iPhone, funcionan solo con la aplicación instalada en el inicio.'],
        ['El problema es de DOVA', 'Escribí a s.dova.py@gmail.com o al WhatsApp 0982 645 463 con la clínica, la hora, la pantalla y una captura sin datos de pacientes.'],
      ] },
      { t: 'Marcar entrada y salida', img: 'helpdesk-fichaje', pie: 'Clínica → Asistencia del personal.', p: 'Tocá **Marcar entrada** al llegar y **Marcar salida** al irte. Con **Ver horas** se consultan las de un período.' }]),
      grupo('Ayuda', cierre('tu administrador o gerente'))],
  },
  gerente: {
    titulo: 'Gerente', bajada: 'La gestión completa del negocio y, si atendés, también tu consulta.',
    dia: [['Al empezar', 'Mirar Inicio: turnos sin confirmar, cuotas vencidas e insumos por acabarse.'], ['Al cerrar', 'Revisar el cierre de caja y el resumen del día.'], ['Cada semana', 'Quién debe, presupuestos sin respuesta y stock.'], ['Cada mes', 'Informe del mes, comisiones, compras y cierre del mes.']],
    noPuede: ['Crear, modificar o eliminar administradores.', 'Entrar a otras clínicas o al panel de DOVA.'],
    noPuedeNota: 'En tu clínica podés ver y hacer todo lo demás, salvo que el administrador haya recortado tus permisos.',
    grupos: [grupo('Primeros pasos', [...ingreso('gerente-menu'),
      { t: 'Inicio: la clínica de un vistazo', img: 'gerente-inicio', pie: 'Inicio, vista La clínica.', p: 'A la izquierda, los turnos de hoy. A la derecha, **Para atender**: lo que necesita una decisión, con lo urgente en rojo. Tocá cada línea para ir directo.' },
      { t: 'Si además atendés pacientes', img: 'gerente-midia', pie: 'Inicio, vista Mi día.', p: 'Con tu usuario vinculado a tu nombre de odontólogo, en Inicio aparece un selector: **La clínica** para gestionar y **Mi día** para tus pacientes. Todo lo clínico está explicado en el capítulo «Atender pacientes».' }]),
    grupo('Equipo, precios y stock', gestion('gerente').slice(0, 5)), grupo('Finanzas e informes', gestion('gerente').slice(5, 10)),
    grupo('Agenda y pacientes', [...agendaRec('gerente'), ...pacientesRec('gerente')]), grupo('Cobros y caja', plataRec('gerente')), grupo('Seguimiento', seguimientoRec('gerente')),
    grupo('Atender pacientes', clinico('gerente')), grupo('Configuración y control', gestion('gerente').slice(10)),
    grupo('Ayuda', cierre('tu administrador', [['Hay que anular un cobro', 'En la ficha del paciente, **Pagos y presupuestos → Anular**, con el motivo. Queda registrado.'], ['Hay que anular una factura', 'Desde su detalle, **Anular factura** o **Nota de crédito**.'], ['Un paciente está cargado dos veces', 'En **Pacientes → Fichas repetidas**, compará las dos y elegí cuál queda. Todo pasa a esa ficha y se puede deshacer.'], ['No veo el selector La clínica / Mi día', 'Tu usuario no está vinculado a un odontólogo. Lo hace el administrador en **Usuarios → Vincular odontólogo**.']]))],
  },
  administrador: {
    titulo: 'Administrador', bajada: 'Puesta en marcha, usuarios y control completo de la clínica.',
    dia: [['El primer día', 'Completar la puesta en marcha que muestra Inicio.'], ['Todos los días', 'Mirar Para atender y el cierre de caja.'], ['Cada mes', 'Informe, comisiones, cierre del mes y copia de los datos.'], ['Cuando cambia el equipo', 'Crear o eliminar usuarios el mismo día.']],
    noPuede: ['Entrar a otras clínicas o al panel de DOVA.', 'Borrar el historial de cambios o modificar lo ya firmado.'],
    noPuedeNota: 'Es el único rol que maneja a otros administradores y sus permisos no se pueden recortar. Conviene que lo tengan una o dos personas; para el resto de la gestión alcanza con el rol Gerente.',
    grupos: [grupo('Primeros pasos', [...ingreso('admin-menu'),
      { t: 'Inicio', img: 'admin-inicio', pie: 'Inicio del administrador.', p: 'Arriba, el avance de la puesta en marcha. Abajo, los turnos de hoy y **Para atender**, con lo urgente en rojo.' }]),
    grupo('Puesta en marcha', [
      { t: 'Los pasos, en orden', p: 'Inicio muestra esta lista y marca sola lo que ya está completo.', pasos: [
        '**Datos de la clínica**: dirección, teléfono y horario, en Configuración.',
        '**Odontólogos y su horario**, en Tratamientos → Odontólogos.',
        '**Tratamientos y precios**, con Lista sugerida o con Importar desde Excel si ya tenés la tuya.',
        '**Sillones**, en Clínica → Sillones y días bloqueados.',
        '**Usuarios del personal**, uno por persona.',
        '**Datos de facturación**: RUC y razón social.',
        '**Pacientes**, con Importar desde Excel. La columna «Saldo anterior» trae lo que cada uno debía.',
        '**Prueba completa**: dar un turno, atenderlo, cobrarlo y cerrar la caja.',
      ] },
      { t: 'Datos de la clínica', img: 'admin-cfg-clinica', pie: 'Configuración → Datos de la clínica.', p: 'El nombre, la dirección, el teléfono y el horario salen en los comprobantes, en los mensajes y en la página web. Revisalos antes de empezar.' },
    ]),
    grupo('Equipo, precios y stock', gestion('admin').slice(0, 5)), grupo('Finanzas e informes', gestion('admin').slice(5, 10)),
    grupo('Agenda y pacientes', [...agendaRec('admin'), ...pacientesRec('admin')]), grupo('Cobros y caja', plataRec('admin')), grupo('Seguimiento', seguimientoRec('admin')),
    grupo('Configuración y control', gestion('admin').slice(10)),
    grupo('Ayuda', [{ t: 'La parte clínica', p: 'Este manual cubre la gestión. Todo lo que hace el odontólogo (consulta, odontograma, recetas, consentimientos) está en el **Manual de Odontólogo**, disponible en Configuración → Manuales.' }, ...cierre('', [['Hay que anular un cobro', 'En la ficha del paciente, **Pagos y presupuestos → Anular**, con el motivo. Queda registrado.'], ['Hay que anular una factura', 'Desde su detalle, **Anular factura** o **Nota de crédito**.'], ['Un paciente está cargado dos veces', 'En **Pacientes → Fichas repetidas**, compará las dos y elegí cuál queda. Todo pasa a esa ficha y se puede deshacer.'], ['Un empleado se fue', 'Eliminá su usuario ese mismo día. Si era odontólogo, usá antes **Pasar turnos**.'], ['Necesito ayuda de DOVA', 'WhatsApp 0982 645 463 o s.dova.py@gmail.com. Si hace falta que entremos a mirar, habilitá el **Acceso de soporte**.']], true)])],
  },
};
