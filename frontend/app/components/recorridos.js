/* Aprender DOVA: recorridos guiados sobre las pantallas de verdad, según los permisos de cada uno.
   Un recorrido muestra y explica; NUNCA guarda nada: solo abre formularios (abrir) y los cierra.
   Un paso: { ruta, sub, sel, titulo, texto, abrir }. Si el elemento no está en esa pantalla, el paso se explica igual en el centro.
   Un recorrido nuevo se suma acá y en LECCIONES (backend/src/modules/capacitacion). */
const DovaRecorridos = (() => {
  const X = DovaExt;
  const { esc, puede, badge, fmtFecha } = X;
  const L = [
    { id: 'agenda', titulo: 'Dar un turno', permisos: ['agenda.create'], bajada: 'Ver el día, reservar y confirmar.',
      pasos: [
        { ruta: 'agenda', sub: 'dia', titulo: 'La agenda', texto: 'Acá ves todos los turnos del día, por hora. Cada bloque es un paciente; al tocarlo se abre su detalle, donde marcás si llegó, si se atendió o si faltó.' },
        { sel: '.dova-cal-vistas', titulo: 'Día, semana, mes o lista', texto: 'Cambiá la vista según lo que busques. La de semana sirve para ofrecer varios días por teléfono.' },
        { sel: '[data-nuevo-turno]', titulo: 'Nuevo turno', texto: 'Con este botón empezás a reservar. Vamos a abrirlo.' },
        { abrir: '[data-nuevo-turno]', sel: '.dova-modal-box [data-buscar-pac]', titulo: 'Primero, el paciente', texto: 'Escribí nombre, apellido o cédula y elegilo de la lista. Si es nuevo, cargalo antes en Pacientes.' },
        { sel: '.dova-modal-box [data-sug]', titulo: 'Sugerir horarios', texto: 'DOVA busca los mejores horarios libres: respeta el horario de cada profesional, los bloqueos y los sillones, y prefiere los que no dejan huecos.' },
        { sel: '.dova-modal-box [type=submit]', titulo: 'Reservar', texto: 'Al reservar, el turno aparece en la agenda. Si el horario ya está ocupado, DOVA lo avisa y no lo pisa.' },
      ], pregunta: { texto: 'Un paciente llegó a la clínica. ¿Dónde lo marcás?', opciones: ['En el detalle de su turno, desde la agenda', 'En la caja', 'En su presupuesto'], correcta: 0, porque: 'Al tocar su turno en la agenda se abre el detalle, con los botones para marcar que llegó, que se atendió o que faltó.' } },
    { id: 'pacientes', titulo: 'Buscar y cargar pacientes', permisos: ['pacientes.view'], bajada: 'La ficha y cómo no duplicarla.',
      pasos: [
        { ruta: 'pacientes', titulo: 'Pacientes', texto: 'La lista de todos los pacientes de la clínica.' },
        { sel: '#pacientes-buscar', titulo: 'Buscá siempre primero', texto: 'Por nombre, apellido, cédula o teléfono, con o sin tildes. Así evitás cargar dos veces a la misma persona.' },
        { sel: '#btn-nuevo-paciente', titulo: 'Nuevo paciente', texto: 'Si no está, se carga con este botón. Con la cédula, DOVA avisa si ya existe.', solo: 'pacientes.create' },
        { sel: '[data-ver-paciente]', titulo: 'Abrir la ficha', texto: 'La ficha reúne sus turnos, tratamientos, presupuestos y pagos. Cada rol ve lo que le corresponde. Queda anotado quién la abrió.' },
      ], pregunta: { texto: 'Llama alguien que no sabés si ya es paciente. ¿Qué hacés?', opciones: ['Lo cargo de nuevo por las dudas', 'Lo busco por cédula o teléfono antes de cargarlo'], correcta: 1, porque: 'Dos fichas de la misma persona parten su historia y su cuenta en dos.' } },
    { id: 'cobrar', titulo: 'Caja y cobros', permisos: ['caja.manage'], bajada: 'Abrir, cobrar y cerrar el día.',
      pasos: [
        { ruta: 'caja', sub: 'hoy', titulo: 'La caja del día', texto: 'Se abre a la mañana con el efectivo que hay en el cajón y se cierra al final contando la plata. Los cobros entran solos.' },
        { sel: '.dova-ext-kpis', titulo: 'Cuánto tiene que haber', texto: 'El primer número es el efectivo que debe haber en el cajón. Lo cobrado con tarjeta o transferencia se muestra aparte: no va al cajón.' },
        { sel: '[data-mov=egreso]', titulo: 'Si sale plata', texto: 'Un gasto pagado con efectivo del cajón se anota como egreso, con el motivo. Si no, el cierre no va a dar.' },
        { sel: '[data-cerrar-caja]', titulo: 'Cerrar', texto: 'Contás los billetes, escribís el total y DOVA muestra la diferencia. Después no se puede modificar.' },
        { ruta: 'pacientes', sel: '[data-ver-paciente]', titulo: 'Dónde se cobra', texto: 'El cobro se registra en la ficha del paciente → Pagos y presupuestos → Registrar cobro. Ahí mismo podés aplicarlo a una cuota y hacer el comprobante.' },
      ], pregunta: { texto: 'Pagaste al cadete con plata del cajón. ¿Qué cargás?', opciones: ['Nada, es poca plata', 'Un egreso con el motivo', 'Un cobro negativo'], correcta: 1, porque: 'El egreso descuenta del efectivo esperado: así el cierre coincide.' } },
    { id: 'presupuesto', titulo: 'Presupuestos y cuotas', permisos: ['presupuestos.manage'], bajada: 'Armarlo, enviarlo y financiarlo.',
      pasos: [
        { ruta: 'presupuestos', titulo: 'Presupuestos', texto: 'Todos los presupuestos, con su estado: borrador, enviado, aceptado, vencido.' },
        { sel: '[data-pres-nuevo]', titulo: 'Nuevo presupuesto', texto: 'Elegís el paciente y los tratamientos; los precios salen del catálogo. Podés ofrecer opciones: por ejemplo, corona de porcelana o de zirconio.' },
        { sel: '[data-ver-pres]', titulo: 'Verlo y enviarlo', texto: 'Desde el detalle se manda al paciente un enlace privado. Él elige qué se hace, ve las cuotas y acepta desde el celular.' },
        { sel: '#pres-estado', titulo: 'Los que no contestaron', texto: 'Filtrá por «Enviado» para saber a quién llamar. También están en Seguimiento → Presupuestos sin respuesta.' },
      ], pregunta: { texto: 'El paciente aceptó y quiere pagar en cuotas. ¿Qué sigue?', opciones: ['Financiar el presupuesto desde su ficha: arma el plan de cuotas', 'Hacer un presupuesto por cada cuota'], correcta: 0, porque: 'El plan arma las cuotas con sus vencimientos, y DOVA avisa las que vencen.' } },
    { id: 'seguimiento', titulo: 'Que nadie se pierda', permisos: ['seguimiento.manage'], bajada: 'A quién llamar hoy y por qué.',
      pasos: [
        { ruta: 'seguimiento', sub: 'bandeja', titulo: 'Seguimiento', texto: 'Junta en un lugar todo lo que quedó pendiente con los pacientes.' },
        { sel: '.dova-ext-kpis', titulo: 'Los números', texto: 'Lo que está en rojo pide atención. Tocá un número para ir a esa lista.' },
        { sel: '[data-subtab=bandeja]', titulo: 'Para contactar', texto: 'La lista de llamados de hoy. Después de cada uno anotás el resultado: agendó, no contesta, volver a llamar.' },
        { sel: '[data-subtab=postratamiento]', titulo: 'Cómo siguen los pacientes', texto: 'Después de una cirugía o una extracción, el paciente cuenta cómo está. Si algo no anda bien, aparece primero, para llamarlo.' },
        { ruta: 'agenda', sub: 'huecos', solo: 'agenda.edit', titulo: 'Llenar y confirmar', texto: 'En la Agenda, esta pestaña muestra quién podría faltar y a quién ofrecerle los huecos de los próximos días.' },
      ], pregunta: { texto: 'Un paciente contesta que tiene fiebre y mucho dolor después de una extracción. ¿Qué hacés?', opciones: ['Lo dejo para el control de la semana que viene', 'Lo llamo ya y le aviso al odontólogo'], correcta: 1, porque: 'DOVA lo marca «Llamar ya». La decisión clínica es siempre del profesional: hay que avisarle.' } },
    { id: 'whatsapp', titulo: 'Contestar WhatsApp', permisos: ['whatsapp.send'], bajada: 'La bandeja del equipo.',
      pasos: [
        { ruta: 'whatsapp', titulo: 'WhatsApp', texto: 'Los mensajes que llegan al número de la clínica. Los ve todo el equipo: nadie depende del celular de una persona.' },
        { sel: '[data-vista=sin_contestar]', titulo: 'Sin contestar', texto: 'Empezá siempre por acá: es quien está esperando una respuesta.' },
        { sel: '.wab-lista', titulo: 'Las conversaciones', texto: 'Al abrir una ves todo lo que se habló, incluso los recordatorios que DOVA mandó solo. Podés asignarla a un compañero o vincularla con la ficha.' },
        { titulo: 'Las 24 horas', texto: 'WhatsApp deja escribir libremente hasta 24 horas después del último mensaje del paciente. Pasado ese tiempo hay que esperar que escriba o usar tu WhatsApp.' },
      ], pregunta: { texto: 'Escribe alguien que no es paciente y pregunta un precio. ¿Qué conviene?', opciones: ['Contestarle y guardarlo como interesado', 'Crearle una ficha de paciente'], correcta: 0, porque: 'En Interesados queda quién es, qué busca y cuándo volver a llamarlo. La ficha se crea cuando viene.' } },
    { id: 'consulta', titulo: 'Atender a un paciente', permisos: ['historia_clinica.edit'], bajada: 'La ficha clínica durante la consulta.',
      pasos: [
        { ruta: 'agenda', sub: 'dia', titulo: 'Tu día', texto: 'Tus turnos están en la Agenda y en Inicio. Desde el turno se abre la consulta del paciente.' },
        { ruta: 'pacientes', sel: '[data-ver-paciente]', titulo: 'La ficha', texto: 'También se llega desde Pacientes. En la ficha están la historia clínica, el odontograma, los tratamientos, las recetas y los estudios.' },
        { titulo: 'Antes de empezar', texto: 'Arriba de la ficha se ven las alergias y alertas de salud. Si el paciente es nuevo, cargá sus antecedentes: una alergia sin preguntar es un riesgo.' },
        { titulo: 'Al terminar', texto: 'Escribí la historia del día y registrá la sesión del tratamiento. Al marcar el turno como atendido, DOVA descuenta los insumos y carga lo que corresponda a la cuenta.' },
        { ruta: 'seguimiento', sub: 'postratamiento', solo: 'seguimiento.manage', titulo: 'Después', texto: 'Acá ves cómo siguen tus pacientes, y anotás qué se hizo con cada respuesta.' },
      ], pregunta: { texto: '¿Cuándo conviene escribir la historia clínica?', opciones: ['A fin de mes, todas juntas', 'El mismo día de la atención'], correcta: 1, porque: 'Se escribe con los datos frescos. En Informes → Calidad clínica ves las atenciones que quedaron sin historia.' } },
    { id: 'inventario', titulo: 'Insumos y pedidos', permisos: ['inventario.view'], bajada: 'Qué hay, qué vence y qué pedir.',
      pasos: [
        { ruta: 'inventario', sub: 'insumos', titulo: 'Insumos', texto: 'Cada insumo con su cantidad y su mínimo. Lo que se usa en cada atención se descuenta solo.' },
        { sel: '[data-subtab=vencen]', titulo: 'Por vencer', texto: 'Los lotes que vencen pronto, para usarlos primero.' },
        { sel: '[data-subtab=comprar]', titulo: 'Qué comprar', texto: 'Con lo que se usó y los turnos agendados, DOVA calcula cuánto alcanza y qué pedir.' },
        { sel: '[data-subtab=ordenes]', titulo: 'Órdenes de compra', texto: 'El pedido se hace acá, alguien lo aprueba y, cuando llega, se recibe controlando lo que vino. Recién ahí entra al stock.' },
      ], pregunta: { texto: 'Llegó el pedido, pero faltan dos cajas. ¿Qué hacés?', opciones: ['Lo recibo completo y listo', 'Recibo solo lo que vino: el resto queda pendiente'], correcta: 1, porque: 'Así el stock dice la verdad y se puede reclamar lo que falta.' } },
    { id: 'sala', titulo: 'Sala, esterilización y equipos', permisos: ['esterilizacion.manage'], bajada: 'El trabajo de la clínica por dentro.',
      pasos: [
        { ruta: 'operaciones', sub: 'sala', titulo: 'Sala de espera', texto: 'Quién llegó, quién está en el sillón y cuánto hace que espera cada uno.' },
        { sel: '[data-subtab=ester]', titulo: 'Esterilización', texto: 'Cada ciclo se registra con sus indicadores. Si uno falla, DOVA no libera el ciclo y avisa si algún paquete ya se usó.' },
        { sel: '[data-subtab=lab]', solo: 'laboratorio.manage', titulo: 'Laboratorio', texto: 'Los trabajos enviados, cuándo vuelven y cuáles están atrasados.' },
        { sel: '[data-subtab=equipos]', solo: 'equipos.manage', titulo: 'Equipos', texto: 'El mantenimiento de cada equipo, con aviso antes de la fecha.' },
      ], pregunta: { texto: 'El indicador químico de un ciclo falló. ¿Se pueden usar los paquetes?', opciones: ['No: van a reprocesar', 'Sí, si se ven bien'], correcta: 0, porque: 'Un ciclo con un indicador fallido no se libera. Los paquetes vuelven a esterilizarse.' } },
    { id: 'dueno', titulo: 'Mirar cómo va la clínica', permisos: ['rentabilidad.view'], bajada: 'Los números que importan, en cinco minutos.',
      pasos: [
        { ruta: 'informes', sub: 'dueno', titulo: 'Panel del dueño', texto: 'El mes hasta hoy, comparado con los mismos días del mes anterior.' },
        { sel: '.dova-dueno-avisos', titulo: 'Qué conviene mirar', texto: 'Lo que hay para resolver, en orden. «Ver» te lleva a la pantalla donde se hace.' },
        { sel: '[data-subtab=calidad]', titulo: 'Calidad clínica', texto: 'Historias sin escribir, consentimientos sin firmar, controles vencidos. Con los casos, para completarlos.' },
        { ruta: 'finanzas', sub: 'deuda', titulo: 'Quién debe', texto: 'La deuda vencida, paciente por paciente, con el mensaje listo para mandar o el compromiso de pago para anotar.' },
        { sel: '[data-subtab=banco]', titulo: 'Conciliación bancaria', texto: 'Cargás el extracto del banco y DOVA muestra a qué cobro corresponde cada movimiento.' },
      ], pregunta: { texto: '¿Qué te dice «Agenda ocupada»?', opciones: ['Cuánto del tiempo abierto de los profesionales se usó', 'Cuántos pacientes nuevos hubo'], correcta: 0, porque: 'Son los minutos atendidos sobre los que cada profesional tenía abiertos.' } },
    { id: 'equipo', titulo: 'Usuarios y permisos', permisos: ['usuarios.manage'], bajada: 'Quién entra y qué puede hacer.',
      pasos: [
        { ruta: 'usuarios', titulo: 'Usuarios', texto: 'Cada persona entra con su propio usuario. Así queda claro quién hizo cada cosa.' },
        { sel: '#btn-nuevo-usuario', titulo: 'Nuevo usuario', texto: 'Le ponés nombre, usuario y rol. La primera vez que entra, DOVA le pide elegir su contraseña.' },
        { sel: '[data-tab=roles]', titulo: 'Roles y permisos', texto: 'El rol define qué ve y qué puede hacer. Para una sola persona, usá «Permisos» en su renglón.' },
        { ruta: 'auditoria', solo: 'auditoria.view', titulo: 'Historial de cambios', texto: 'Todo lo importante queda anotado: quién, qué y cuándo.' },
      ], pregunta: { texto: 'Alguien deja la clínica. ¿Qué hacés con su usuario?', opciones: ['Le paso su clave a quien lo reemplaza', 'Lo elimino, y al nuevo le creo el suyo'], correcta: 1, porque: 'Sus registros se conservan y nadie más entra con su nombre.' } },
    { id: 'cuenta', titulo: 'Tu cuenta', permisos: [], bajada: 'Contraseña, letra y bloqueo.',
      pasos: [
        { ruta: 'configuracion', titulo: 'Configuración', texto: 'Acá está lo tuyo: cómo se ve DOVA y tu contraseña.' },
        { sel: '[name=tam-letra]', titulo: 'Letra más grande', texto: 'Si te cuesta leer, elegí la letra grande. Te acompaña en cualquier computadora.' },
        { sel: '#btn-logout-todas', titulo: 'Si perdiste el celular', texto: 'Con esto cerrás tu sesión en todos los dispositivos.' },
        { titulo: 'Al levantarte', texto: 'Si dejás la computadora, DOVA bloquea la pantalla sola después de unos minutos. Tu usuario es personal: no lo prestes.' },
      ], pregunta: { texto: 'Una compañera olvidó su clave y necesita entrar. ¿Qué corresponde?', opciones: ['Prestarle la mía', 'Pedir al administrador que le haga una nueva'], correcta: 1, porque: 'Con tu clave, lo que ella haga queda a tu nombre.' } },
  ];
  const paraMi = () => L.filter((l) => !l.permisos.length || puede(...l.permisos));
  const espera = async (sel, ms = 3500) => { const t = Date.now(); for (;;) { const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length); if (e || Date.now() - t > ms) return e || null; await new Promise((r) => setTimeout(r, 120)); } };

  // ---------- El recorrido
  async function recorrer(id, alTerminar) {
    const l = L.find((x) => x.id === id); const pasos = l.pasos.filter((p) => !p.solo || puede(p.solo)); let i = 0; let vivo = true; let actual = null;
    const capa = document.createElement('div'); capa.className = 'dova-rec'; capa.innerHTML = '<div class="dova-rec-foco" hidden></div><div class="dova-rec-tarjeta" role="dialog" aria-modal="false" aria-live="polite" tabindex="-1"></div>'; document.body.appendChild(capa);
    const foco = capa.querySelector('.dova-rec-foco'); const tarjeta = capa.querySelector('.dova-rec-tarjeta');
    const ubicar = () => {
      if (!vivo) return; const r = actual && actual.isConnected ? actual.getBoundingClientRect() : null; const hay = r && r.width; foco.hidden = !hay; capa.classList.toggle('sin-foco', !hay);
      const w = tarjeta.offsetWidth; const h = tarjeta.offsetHeight; const W = window.innerWidth; const H = window.innerHeight; let x = (W - w) / 2; let y = (H - h) / 2;
      if (hay) { Object.assign(foco.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${Math.min(r.height, H) + 12}px` }); x = Math.min(Math.max(12, r.left), W - w - 12); y = r.bottom + 16 + h < H ? r.bottom + 16 : r.top - h - 16 > 8 ? r.top - h - 16 : H - h - 12; }
      tarjeta.style.left = `${Math.max(8, x)}px`; tarjeta.style.top = `${Math.max(8, y)}px`;
    };
    const teclas = (e) => { if (e.key === 'Escape') salir(); };
    function salir() { vivo = false; capa.remove(); window.removeEventListener('resize', ubicar); document.removeEventListener('scroll', ubicar, true); document.removeEventListener('keydown', teclas, true); clearInterval(tic); X.cerrarModal(); }
    const tic = setInterval(ubicar, 400); window.addEventListener('resize', ubicar); document.addEventListener('scroll', ubicar, true); document.addEventListener('keydown', teclas, true);
    async function mostrar(n) {
      i = n; const p = pasos[i]; actual = null; if (!p.abrir && !(p.sel || '').includes('.dova-modal-box')) X.cerrarModal();
      if (p.ruta) { if (p.sub) window.DovaSubPendiente = p.sub; await DovaApp.navegar(p.ruta); } if (!vivo) return;
      if (p.abrir && !document.querySelector('.dova-modal-box')) { const b = await espera(p.abrir); if (b) b.click(); }
      if (p.sel) actual = await espera(p.sel); if (!vivo || i !== n) return; if (actual) actual.scrollIntoView({ block: 'center', inline: 'nearest' });
      tarjeta.innerHTML = `<p class="dova-nota">${esc(l.titulo)} · paso ${i + 1} de ${pasos.length}</p><h3>${esc(p.titulo)}</h3><p>${esc(p.texto)}</p>${p.sel && !actual ? '<p class="dova-nota">En tu pantalla ahora no hay nada para señalar: aparece cuando haya datos.</p>' : ''}
        <div class="dova-rec-botones"><button type="button" class="dova-btn-link" data-salir>Salir</button><span>${i ? '<button type="button" class="dova-btn-secundario" data-antes>Anterior</button>' : ''}<button type="button" class="dova-btn-primary" data-sig>${i === pasos.length - 1 ? 'Terminar' : 'Siguiente'}</button></span></div>`;
      tarjeta.querySelector('[data-salir]').addEventListener('click', salir); const a = tarjeta.querySelector('[data-antes]'); if (a) a.addEventListener('click', () => mostrar(i - 1)); tarjeta.querySelector('[data-sig]').addEventListener('click', () => (i === pasos.length - 1 ? preguntar() : mostrar(i + 1))); ubicar(); tarjeta.querySelector('[data-sig]').focus({ preventScroll: true });
    }
    function preguntar() {
      X.cerrarModal(); actual = null; const q = l.pregunta;
      tarjeta.innerHTML = `<p class="dova-nota">${esc(l.titulo)} · para repasar</p><h3>${esc(q.texto)}</h3><div class="dova-rec-opciones">${q.opciones.map((o, k) => `<button type="button" class="dova-btn-secundario" data-op="${k}">${esc(o)}</button>`).join('')}</div><p data-res aria-live="assertive"></p><div class="dova-rec-botones"><button type="button" class="dova-btn-link" data-salir>Salir</button><button type="button" class="dova-btn-primary" data-listo hidden>Listo</button></div>`; ubicar();
      tarjeta.querySelector('[data-salir]').addEventListener('click', salir); tarjeta.querySelectorAll('[data-op]').forEach((b) => b.addEventListener('click', async () => {
        const bien = Number(b.dataset.op) === q.correcta; tarjeta.querySelector('[data-res]').innerHTML = bien ? `<strong>Así es.</strong> ${esc(q.porque)}` : 'Todavía no. Pensalo de nuevo y elegí otra.'; if (!bien) { b.disabled = true; ubicar(); return; }
        tarjeta.querySelectorAll('[data-op]').forEach((x) => { x.disabled = true; }); tarjeta.querySelector('[data-listo]').hidden = false; ubicar(); try { await DOVA.post(`/capacitacion/${id}`, {}); } catch (e) { X.toast('No se pudo guardar el avance', 'error'); }
      })); tarjeta.querySelector('[data-listo]').addEventListener('click', () => { salir(); if (alTerminar) alTerminar(); });
    }
    await mostrar(0);
  }

  // ---------- La sección
  async function aprender(c, navegar) {
    const r = await DOVA.get('/capacitacion'); const de = new Map(r.terminadas.map((t) => [t.leccion, t.terminadaEn])); const l = paraMi(); const n = l.filter((x) => de.has(x.id)).length; const sig = l.find((x) => !de.has(x.id));
    c.innerHTML = `<p>Recorridos cortos sobre las pantallas de verdad, elegidos según lo que hacés. <strong>No guardan nada</strong>: podés hacerlos sin miedo, las veces que quieras.</p>
      <p class="dova-nota">${n} de ${l.length} terminados.${sig ? '' : ' Terminaste todos.'}</p>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Recorrido</th><th>Pasos</th><th>Estado</th><th></th></tr></thead><tbody>${l.map((x) => `<tr><td><strong>${esc(x.titulo)}</strong><div class="dova-nota">${esc(x.bajada)}</div></td><td>${x.pasos.filter((p) => !p.solo || puede(p.solo)).length}</td><td>${de.has(x.id) ? `${badge('Terminado', 'ok')} <span class="dova-nota">${fmtFecha(de.get(x.id))}</span>` : '<span class="dova-nota">Sin hacer</span>'}</td><td class="dova-ext-acciones"><button type="button" class="${x === sig ? 'dova-btn-primary' : 'dova-btn-link'}" data-rec="${x.id}">${de.has(x.id) ? 'Repetir' : 'Empezar'}</button></td></tr>`).join('')}</tbody></table></div>
      <p class="dova-nota">El manual completo de tu rol, en PDF, está en Configuración → Manuales.</p>`;
    c.querySelectorAll('[data-rec]').forEach((b) => b.addEventListener('click', () => recorrer(b.dataset.rec, () => navegar('aprender')).catch((e) => X.toast(e.message, 'error'))));
  }
  async function equipo(c) {
    const r = await DOVA.get('/capacitacion/equipo'); const T = new Map(L.map((x) => [x.id, x.titulo]));
    c.innerHTML = `<p class="dova-nota">Qué recorridos terminó cada persona. Es para saber a quién ayudar: DOVA no mide errores ni tiempos.</p><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Persona</th><th>Terminados</th><th>Último</th></tr></thead><tbody>${r.map((u) => `<tr><td>${esc(u.nombre)}<div class="dova-nota">${esc(u.rol || '')}</div></td><td>${u.terminadas.length ? esc(u.terminadas.map((x) => T.get(x) || x).join(', ')) : '<span class="dova-nota">Ninguno todavía</span>'}</td><td>${u.ultima ? fmtFecha(u.ultima) : '-'}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function seccion(root, { navegar }) {
    root.innerHTML = '<h2 class="dova-view-title">Aprender DOVA</h2><div data-subs></div>';
    X.subPestanas(root.querySelector('[data-subs]'), [{ id: 'mios', texto: 'Mis recorridos', render: (c) => aprender(c, navegar) }, { id: 'equipo', texto: 'El equipo', visible: puede('usuarios.manage'), render: equipo }]);
  }
  return { seccion, recorrer, paraMi, _L: L };
})();
window.DovaRecorridos = DovaRecorridos;
DovaPantallas.registrar('aprender', { dibujar: (contenedor, { navegar }) => DovaRecorridos.seccion(contenedor, { navegar }) });
