# Contrato de prestación del servicio DOVA y de encargo de tratamiento de datos

> Modelo para completar con cada clínica. Los campos entre corchetes `[ ]` se completan antes de firmar.
> Es un modelo de partida: conviene que lo revise un abogado antes de usarlo por primera vez.

En la ciudad de [ciudad], a los [día] días del mes de [mes] de [año], entre:

**El PRESTADOR:** Sergio Espínola, con C.I. N.º [número], domiciliado en [domicilio], que presta el servicio con el nombre comercial DOVA (en adelante, «DOVA»); y

**La CLÍNICA:** [razón social o nombre del profesional], con RUC N.º [número], domiciliada en [domicilio], representada en este acto por [nombre y C.I. del representante] (en adelante, «la Clínica»);

convienen en celebrar el presente contrato, que se regirá por las siguientes cláusulas.

## Primera. Objeto

DOVA presta a la Clínica el servicio de uso del sistema de gestión odontológica DOVA en la nube (en adelante, «el Servicio»), en el plan **[Esencial / Base / Completo / Premium]**, con los módulos que ese plan incluye según la página de planes vigente a la fecha de firma, más los siguientes módulos adicionales: [ninguno / detallar].

## Segunda. Precio y forma de pago

1. La Clínica pagará a DOVA la suma mensual de **Gs. [monto]** ([monto en letras] guaraníes), por mes adelantado, dentro de los primeros [cinco (5)] días de cada mes.
2. El pago se hará por transferencia bancaria a la cuenta que DOVA indique por escrito, o por el medio que las partes acuerden.
3. [Opcional: Los primeros [N] meses tienen un precio promocional de Gs. [monto].]
4. Si un mes no se paga dentro de los quince (15) días siguientes a su vencimiento, DOVA podrá suspender el acceso, previo aviso a la Clínica. Durante la suspensión los datos se conservan sin cambios y el acceso se restablece al regularizar el pago.
5. DOVA podrá actualizar el precio con un aviso previo de al menos treinta (30) días. La Clínica podrá rescindir el contrato antes de que rija el nuevo precio, sin penalidad.

## Tercera. Plazo

El contrato rige desde la fecha de firma por tiempo indeterminado. La Clínica puede rescindirlo en cualquier momento con un aviso escrito de treinta (30) días. DOVA puede rescindirlo con un aviso de noventa (90) días, o de inmediato ante un incumplimiento grave de la Clínica.

## Cuarta. Obligaciones de DOVA

1. Mantener el Servicio disponible con sus mejores esfuerzos y programar, en lo posible, los mantenimientos fuera del horario de atención habitual.
2. Realizar una copia de seguridad diaria de la base de datos, cifrada, conservada durante treinta (30) días.
3. Prestar soporte por WhatsApp y correo electrónico en días hábiles, con prioridad para los problemas que impidan atender pacientes.
4. Capacitar al personal de la Clínica en el uso del sistema en [una (1)] sesión inicial de hasta [dos (2)] horas.
5. Cumplir las obligaciones de encargado del tratamiento de la cláusula séptima.

## Quinta. Obligaciones de la Clínica

1. Pagar el precio en tiempo y forma.
2. Usar el Servicio solo para la gestión de su actividad odontológica y de acuerdo con la ley.
3. Administrar los usuarios de su personal, mantener las claves en reserva y dar de baja a quien deje de trabajar con ella.
4. Informar a sus pacientes sobre el tratamiento de sus datos y contar con la base legal correspondiente.
5. Emitir sus facturas y cumplir sus obligaciones fiscales: los comprobantes de DOVA son comprobantes internos de cobro, no facturas.

## Sexta. Propiedad de los datos

Los datos que la Clínica carga en el Servicio son de la Clínica. DOVA no adquiere ningún derecho sobre ellos. La Clínica puede descargarlos en cualquier momento desde Configuración.

## Séptima. Encargo del tratamiento de datos personales

Esta cláusula cumple lo dispuesto para el encargo de tratamiento en la Ley N.º 7593/2025 «De protección de datos personales en la República del Paraguay».

1. **Roles.** La Clínica es la responsable del tratamiento de los datos de sus pacientes. DOVA es el encargado del tratamiento.
2. **Objeto, naturaleza y finalidad.** DOVA trata los datos solo para prestar el Servicio: almacenarlos, mostrarlos a los usuarios autorizados por la Clínica, hacer copias de seguridad, enviar los mensajes que la Clínica active y dar soporte a pedido de la Clínica.
3. **Duración.** El encargo dura lo mismo que el contrato, más el plazo de devolución y eliminación del punto 14.
4. **Tipos de datos.** Datos de identificación y contacto; datos de salud (antecedentes, alergias, medicación, historia clínica, odontograma, imágenes y consentimientos); datos de turnos, presupuestos, cobros y mensajes.
5. **Categorías de titulares.** Pacientes de la Clínica y sus representantes, y personal de la Clínica que usa el sistema.
6. **Instrucciones.** DOVA trata los datos solo según las instrucciones de la Clínica, que se expresan en este contrato y en la configuración que la Clínica hace en el sistema. Si DOVA considera que una instrucción infringe la ley, lo informará a la Clínica.
7. **Confidencialidad.** DOVA guarda secreto sobre los datos y exige el mismo compromiso a cualquier persona que trabaje con él.
8. **Seguridad.** DOVA aplica, como mínimo: comunicación cifrada (HTTPS); contraseñas guardadas con bcrypt; separación de datos por clínica y permisos por rol; cierre de sesión al cerrar la pestaña y bloqueo por inactividad; registro de auditoría inalterable; sellado de consentimientos firmados con huella SHA-256; y copias de seguridad diarias cifradas con AES-256.
9. **Subencargados.** La Clínica autoriza a DOVA a usar los siguientes proveedores: Render (servidores y base de datos, Estados Unidos), GitHub (copias de seguridad cifradas, Estados Unidos), Netlify (página pública de DOVA, sin datos de pacientes, Estados Unidos) y, solo si la Clínica activa esas funciones, Meta Platforms (WhatsApp Business, Estados Unidos), un proveedor de correo electrónico y Pagopar (cobro en línea, Paraguay). DOVA avisará a la Clínica con treinta (30) días de anticipación antes de agregar o cambiar un subencargado, y la Clínica podrá oponerse rescindiendo el contrato. DOVA sigue respondiendo ante la Clínica por sus subencargados. Si la Clínica activa la factura electrónica, DOVA transmite en su nombre los datos de cada factura al SIFEN de la DNIT; la DNIT los recibe como autoridad tributaria, no como subencargado. Si la Clínica autoriza el dictado con el servicio de voz del navegador, el audio va directamente del navegador a su fabricante, por decisión de la Clínica; DOVA no lo recibe ni lo guarda.
10. **Transferencias al exterior.** La Clínica conoce y autoriza que los datos se alojen en servidores fuera del Paraguay, con los proveedores del punto 9, que ofrecen garantías contractuales de seguridad y confidencialidad.
11. **Derechos de los titulares.** DOVA ayudará a la Clínica a responder los pedidos de acceso, rectificación, supresión, oposición y portabilidad de sus pacientes. El sistema permite descargar el expediente completo de un paciente.
12. **Incidentes de seguridad.** Si DOVA conoce un incidente que afecte datos de la Clínica, la avisará sin demora, y en todo caso dentro de las veinticuatro (24) horas, con la información disponible para que la Clínica pueda notificar a la autoridad de control dentro de las setenta y dos (72) horas que fija la ley.
13. **Acceso del personal de DOVA.** El panel de administración de DOVA no muestra datos de pacientes. El personal de DOVA solo accede a los datos de la Clínica cuando su administrador habilita el «Acceso de soporte» desde la Configuración del Servicio, por el plazo que la Clínica elija (de una hora a tres días), o cuando la Clínica le crea un usuario para soporte. Durante ese acceso el soporte tiene las mismas facultades que un administrador de la Clínica; cada ingreso y cada acción quedan registrados en la auditoría de la Clínica, su administrador recibe un aviso al ingresar el soporte y puede revocar el acceso en cualquier momento, con efecto inmediato.
14. **Fin del encargo.** Al terminar el contrato, la Clínica tiene treinta (30) días para descargar sus datos. Vencido ese plazo, DOVA los elimina de sus sistemas, y las copias de seguridad se eliminan al cumplirse su ciclo de treinta (30) días, salvo que una ley obligue a conservarlos. A pedido de la Clínica, DOVA certificará la eliminación por escrito.
15. **Auditoría.** DOVA pondrá a disposición de la Clínica la información necesaria para demostrar el cumplimiento de esta cláusula.

## Octava. Responsabilidad

1. DOVA es una herramienta de registro y organización. Las decisiones clínicas, el contenido de la historia clínica y los consentimientos informados son responsabilidad exclusiva de los profesionales de la Clínica.
2. DOVA responde por los daños directos que cause por culpa propia en la prestación del Servicio, hasta un monto equivalente a lo pagado por la Clínica en los doce (12) meses anteriores al hecho. No responde por lucro cesante, por fallas de servicios de terceros (conexión a internet, WhatsApp, correo, pasarelas de pago) ni por el uso indebido de los accesos de la Clínica. Esta limitación no se aplica en caso de dolo o culpa grave.

## Novena. Términos generales

Forman parte de este contrato los Términos y condiciones del servicio (https://dova.onrender.com/dova/terminos.html) y la Política de privacidad (https://dova.onrender.com/dova/privacidad.html) vigentes a la fecha de firma. Si algo de esos documentos contradice este contrato, prevalece este contrato.

## Décima. Comunicaciones

Las comunicaciones entre las partes se harán por escrito a estos datos:

- DOVA: s.dova.py@gmail.com · WhatsApp 0982 645 463
- La Clínica: [correo] · [teléfono]

## Undécima. Ley aplicable y jurisdicción

Este contrato se rige por las leyes de la República del Paraguay. Ante cualquier diferencia, las partes intentarán resolverla de buena fe; si no fuera posible, se someterán a los tribunales ordinarios de la ciudad de Asunción.

En prueba de conformidad, se firman dos (2) ejemplares de un mismo tenor y a un solo efecto, en el lugar y la fecha indicados al comienzo.

| | |
|---|---|
| **Por DOVA** | **Por la Clínica** |
| Firma: ______________________ | Firma: ______________________ |
| Aclaración: Sergio Espínola | Aclaración: [nombre] |
| C.I.: [número] | C.I.: [número] |
