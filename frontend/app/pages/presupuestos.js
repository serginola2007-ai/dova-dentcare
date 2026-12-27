/* Sección Presupuestos (Movimientos → Presupuestos).
   - Lista de todos los presupuestos de la clínica, con búsqueda (nombre, C.I. o N.º),
     estado, fechas y odontólogo; detalle con sus tratamientos, PDF y cambios de estado.
   - Nuevo presupuesto: NO se puede guardar sin la C.I. del paciente (si no la
     tiene cargada, se carga acá) ni sin al menos un tratamiento del catálogo.
     El servidor hace la misma verificación (no depende de esta pantalla).
   - Opciones alternativas (un número igual en dos filas), edición con historial de versiones y
     enlace para que el paciente elija y acepte desde su celular (Mi pago).
   Uso: DovaPresupuestos.seccion(root, navegar, params) — params 'nuevo' abre el formulario. */
const DovaPresupuestos = (() => {
  const X = DovaExt;
  const { esc, fmtFecha, fmtGs, puede, badge, etiqueta, hoy, sumarDias, toast } = X;
  const NIVEL = { borrador: 'info', enviado: 'atencion', aceptado: 'ok', rechazado: 'critica', vencido: 'critica', cancelado: 'critica' };
  const SIGUIENTE = { borrador: ['enviado', 'aceptado', 'cancelado'], enviado: ['aceptado', 'rechazado', 'vencido', 'cancelado'], vencido: ['enviado', 'cancelado'], rechazado: [], aceptado: ['cancelado'], cancelado: [] };
  const TEXTO = { enviado: 'Marcar enviado', aceptado: 'Aceptado', rechazado: 'Rechazado', vencido: 'Vencido', cancelado: 'Cancelar' };
  const ESTADOS = ['borrador', 'enviado', 'aceptado', 'rechazado', 'vencido', 'cancelado'];
  const num = (v) => Number(v) || 0;
  let navegar = () => {};
  const filtros = { q: '', estado: '', desde: '', hasta: '', odontologoId: '' };

  // params 'nuevo': abre directo el formulario (acceso rápido del diseño mecánico).
  async function seccion(root, nav, params) {
    navegar = nav || navegar;
    root.innerHTML = '<div data-pres-vista></div>';
    if (params === 'nuevo' && puede('presupuestos.manage')) return nuevo(root.firstElementChild);
    const ed = /^editar-(\d+)$/.exec(params || '');
    if (ed && puede('presupuestos.manage')) { try { return await nuevo(root.firstElementChild, await DOVA.get(`/presupuestos/${ed[1]}`)); } catch (e) { toast(e.message, 'error'); } }
    await lista(root.firstElementChild);
  }

  // ------------------------------------------------------------ Lista
  async function lista(c) {
    const odos = await X.opcionesOdontologos().catch(() => []);
    const crear = puede('presupuestos.manage');
    c.innerHTML = `
      <div class="dova-pres-cab">
        <h2 class="dova-view-title">Presupuestos</h2>
        <div class="dova-ext-acciones">${puede('clinica.config.manage') ? '<button type="button" class="dova-btn-secundario" data-pres-cuotas>Cuotas para el paciente</button>' : ''}
        ${crear ? '<button type="button" class="dova-btn-primary" data-pres-nuevo>+ Nuevo presupuesto</button>' : ''}</div>
      </div>
      <form class="dova-ext-filtros" data-pres-filtros>
        <div style="flex:1;min-width:200px"><label for="pres-q">Buscar</label><input id="pres-q" name="q" type="search" placeholder="Nombre, C.I. o N.º" value="${esc(filtros.q)}" autocomplete="off"/></div>
        <div><label for="pres-estado">Estado</label><select id="pres-estado" name="estado"><option value="">Todos</option>${ESTADOS.map((e) => `<option value="${e}" ${filtros.estado === e ? 'selected' : ''}>${esc(etiqueta(e))}</option>`).join('')}</select></div>
        <div><label for="pres-desde">Desde</label><input id="pres-desde" name="desde" type="date" value="${esc(filtros.desde)}"/></div>
        <div><label for="pres-hasta">Hasta</label><input id="pres-hasta" name="hasta" type="date" value="${esc(filtros.hasta)}"/></div>
        <div><label for="pres-odo">Odontólogo</label><select id="pres-odo" name="odontologoId"><option value="">Todos</option>${odos.map(([id, n]) => `<option value="${id}" ${String(filtros.odontologoId) === String(id) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      </form>
      <p class="dova-nota" data-pres-resumen></p>
      <div data-pres-tabla>${X.cargando}</div>`;
    const f = c.querySelector('[data-pres-filtros]');
    let t = null;
    const recargar = () => cargarTabla(c);
    f.addEventListener('submit', (e) => { e.preventDefault(); recargar(); });
    f.addEventListener('input', (e) => { if (e.target.name === 'q') { clearTimeout(t); t = setTimeout(() => { if (f.isConnected) recargar(); }, 300); } });
    f.addEventListener('change', (e) => { if (e.target.name !== 'q') recargar(); });
    const bn = c.querySelector('[data-pres-nuevo]');
    if (bn) bn.addEventListener('click', () => nuevo(c));
    const bq = c.querySelector('[data-pres-cuotas]'); if (bq) bq.addEventListener('click', () => configurarCuotas());
    await cargarTabla(c);
  }

  async function cargarTabla(c) {
    const f = c.querySelector('[data-pres-filtros]');
    if (!f) return; // se cambió de pantalla (por ejemplo a "Nuevo presupuesto") antes de que termine la búsqueda
    Object.keys(filtros).forEach((k) => { filtros[k] = f[k] ? f[k].value.trim() : ''; });
    const qs = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v)).toString();
    const caja = c.querySelector('[data-pres-tabla]');
    let r;
    try { r = await DOVA.get(`/presupuestos${qs ? `?${qs}` : ''}`); } catch (e) { caja.innerHTML = `<p class="dova-error-text">${esc(e.message)}</p>`; return; }
    if (!caja.isConnected) return;
    const anio = (r.resumenAnio || []);
    const de = (e) => anio.find((x) => x.estado === e) || { cantidad: 0, total: 0 };
    c.querySelector('[data-pres-resumen]').textContent = `Este año: ${DovaAyudantes.cant(de('aceptado').cantidad, 'aceptado(s)')} por ${fmtGs(de('aceptado').total)} · ${de('enviado').cantidad + de('borrador').cantidad} esperando respuesta.`;
    caja.innerHTML = `<div class="dova-ext-tabla-wrap"><table class="dova-tabla dova-pres-tabla">
      <thead><tr><th>N.º</th><th>Fecha</th><th>Paciente</th><th>C.I.</th><th>Odontólogo</th><th class="num">Total</th><th>Estado</th><th></th></tr></thead>
      <tbody>${r.items.map((p) => `<tr>
        <td>${p.id}</td><td>${fmtFecha(p.fecha)}</td>
        <td><button type="button" class="dova-btn-link" data-ir-pac="${p.paciente_id}">${esc(`${p.paciente_nombre} ${p.paciente_apellido}`)}</button></td>
        <td>${esc(p.paciente_ci || '—')}</td><td>${esc(p.odontologo_nombre || '—')}</td>
        <td class="num">${fmtGs(p.total)}</td><td>${badge(etiqueta(p.estado), NIVEL[p.estado])}</td>
        <td class="dova-ext-acciones"><button type="button" class="dova-btn-link" data-ver-pres="${p.id}">Ver</button></td></tr>`).join('')
        || '<tr><td colspan="8">No hay presupuestos con estos filtros.</td></tr>'}</tbody></table></div>
      ${r.items.length >= 100 ? '<p class="dova-nota">Se muestran los 100 más recientes. Usá los filtros para encontrar otros.</p>' : ''}`;
    caja.querySelectorAll('[data-ver-pres]').forEach((b) => b.addEventListener('click', () => detalle(Number(b.dataset.verPres), () => cargarTabla(c))));
    caja.querySelectorAll('[data-ir-pac]').forEach((b) => b.addEventListener('click', () => navegar('paciente', b.dataset.irPac)));
  }

  // ------------------------------------------------------------ Detalle
  async function detalle(id, alCambiar) {
    let p;
    try { p = await DOVA.get(`/presupuestos/${id}`); } catch (e) { toast(e.message, 'error'); return; }
    const maneja = puede('presupuestos.manage');
    const box = X.modal(`Presupuesto N.º ${p.id}`, `
      <p><strong>${esc(`${p.paciente_nombre} ${p.paciente_apellido}`)}</strong> · ${fmtFecha(p.fecha)}${p.vencimiento ? ` · válido hasta ${fmtFecha(p.vencimiento)}` : ''} · ${badge(etiqueta(p.estado), NIVEL[p.estado])}</p>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Tratamiento</th><th>Pieza</th><th>Cant.</th><th>Precio</th><th>Subtotal</th></tr></thead>
      <tbody>${(p.items || []).map((i) => `<tr><td>${esc(i.descripcion)}${i.alternativa ? ` ${badge(`Opción ${letra(p.items, i)} del grupo ${i.alternativa}`, 'info')}` : ''}</td><td>${esc(i.pieza || '—')}</td><td>${num(i.cantidad)}</td><td class="num">${fmtGs(i.precio_unitario)}</td><td class="num">${fmtGs(num(i.cantidad) * num(i.precio_unitario))}</td></tr>`).join('')}</tbody></table></div>
      <p class="dova-op-total">${num(p.descuento) ? `Descuento ${DovaAyudantes.fmtPct(num(p.descuento))} · ` : ''}Total: <strong>${fmtGs(p.total)}</strong></p>
      ${p.observaciones ? `<p class="dova-nota">${esc(p.observaciones)}</p>` : ''}
      ${tieneOpciones(p.items) ? '<p class="dova-nota">De cada grupo se elige una opción. En el total suma la primera (la recomendada).</p>' : ''}
      ${p.version > 1 ? '<p><button type="button" class="dova-btn-link" data-versiones>Ver historial de versiones</button></p>' : ''}
      <p class="dova-error-text" data-error style="display:none"></p>
      <div class="dova-modal-actions">
        ${maneja && ['borrador', 'enviado', 'vencido'].includes(p.estado) ? '<button type="button" class="dova-btn-secundario" data-enlace>Mandar al paciente</button><button type="button" class="dova-btn-secundario" data-editar>Editar</button>' : ''}
        ${maneja && ['borrador', 'enviado'].includes(p.estado) && p.items.length > 1 ? '<button type="button" class="dova-btn-secundario" data-elegir>Aceptó una parte</button>' : ''}
        <button type="button" class="dova-btn-secundario" data-pdf>PDF</button>
        ${maneja ? (SIGUIENTE[p.estado] || []).map((s) => `<button type="button" class="dova-btn-secundario ${['rechazado', 'cancelado', 'vencido'].includes(s) ? 'dova-ext-peligro' : ''}" data-est="${s}">${TEXTO[s]}</button>`).join('') : ''}
        <button type="button" class="dova-btn-secundario" data-ficha>Ver ficha</button>
        <button type="button" class="dova-btn-primary" data-cerrar-modal>Cerrar</button>
      </div>`, { ancho: 'ancho' });
    if (!box) return;
    const err = box.querySelector('[data-error]');
    box.querySelector('[data-pdf]').addEventListener('click', () => DOVA.descargarPdf(`/comprobantes/presupuesto/${p.id}`, `presupuesto-${p.id}.pdf`).catch((e) => toast(e.message, 'error')));
    const en = (sel, fn) => { const b = box.querySelector(sel); if (b) b.addEventListener('click', fn); };
    en('[data-versiones]', () => historial(p.id));
    en('[data-elegir]', () => elegir(p, alCambiar));
    en('[data-editar]', () => { const c = document.querySelector('[data-pres-vista]'); X.cerrarModal(); if (c) nuevo(c, p); else navegar('presupuestos', `editar-${p.id}`); });
    en('[data-enlace]', async () => {
      err.style.display = 'none';
      try { mostrarEnlace(await DOVA.post(`/presupuestos/${p.id}/enlace`, {})); if (alCambiar) alCambiar(); } catch (e) { err.textContent = e.message; err.style.display = 'block'; }
    });
    box.querySelector('[data-ficha]').addEventListener('click', () => { X.cerrarModal(); navegar('paciente', p.paciente_id); });
    box.querySelectorAll('[data-est]').forEach((b) => b.addEventListener('click', async () => {
      err.style.display = 'none';
      try {
        await DOVA.patch(`/presupuestos/${p.id}/estado`, { estado: b.dataset.est });
        X.cerrarModal(); toast('Estado actualizado', 'ok'); if (alCambiar) alCambiar();
      } catch (e) {
        if (e.codigo === 'ELEGIR_ALTERNATIVA') { elegir(p, alCambiar); return; }
        err.textContent = e.message; err.style.display = 'block'; }
    }));
  }

  const tieneOpciones = (items) => { const g = items.map((i) => i.alternativa).filter(Boolean); return new Set(g).size < g.length; };
  const letra = (items, i) => String.fromCharCode(65 + items.filter((x) => x.alternativa === i.alternativa).indexOf(i));

  // Qué aceptó el paciente: tratamientos sueltos con casilla y, de cada grupo de opciones, una sola.
  function elegir(p, alCambiar) {
    const primeras = new Set(); const marcado = (i) => { if (!i.alternativa) return true; if (primeras.has(i.alternativa)) return false; primeras.add(i.alternativa); return true; };
    const box = X.modal('¿Qué aceptó el paciente?', `<form class="dova-ext-modal-form"><div class="dova-pres-elegir">
      ${p.items.map((i) => `<label class="dova-check"><input type="checkbox" value="${i.id}" data-grupo="${i.alternativa || ''}" ${marcado(i) ? 'checked' : ''}/> <span>${esc(i.descripcion)}${i.pieza ? ` · pieza ${esc(i.pieza)}` : ''}${i.alternativa ? ` · opción ${letra(p.items, i)} del grupo ${i.alternativa}` : ''}</span> <strong>${fmtGs(num(i.cantidad) * num(i.precio_unitario))}</strong></label>`).join('')}</div>
      <p class="dova-op-total">Total: <strong data-total></strong></p>
      <p class="dova-nota">El presupuesto queda aceptado solo con lo marcado. La propuesta completa se conserva en el historial de versiones.</p>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Aceptar lo marcado</button></div></form>`);
    const f = box.querySelector('form'); const cs = [...f.querySelectorAll('input[type=checkbox]')];
    const sumar = () => { const t = p.items.filter((i, k) => cs[k].checked).reduce((s, i) => s + num(i.cantidad) * num(i.precio_unitario), 0); f.querySelector('[data-total]').textContent = fmtGs(Math.round(t * (1 - num(p.descuento) / 100))); f.querySelector('[type=submit]').disabled = !cs.some((x) => x.checked); };
    cs.forEach((x) => x.addEventListener('change', () => { if (x.checked && x.dataset.grupo) cs.forEach((o) => { if (o !== x && o.dataset.grupo === x.dataset.grupo) o.checked = false; }); sumar(); })); sumar();
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const e2 = f.querySelector('[data-error]'); e2.hidden = true;
      try { await DOVA.post(`/presupuestos/${p.id}/aceptar`, { items: cs.filter((x) => x.checked).map((x) => Number(x.value)) }); X.cerrarModal(); toast('Presupuesto aceptado', 'ok'); if (alCambiar) alCambiar(); } catch (e) { e2.textContent = e.message; e2.hidden = false; }
    });
  }

  const MOTIVO = { creado: 'Se creó', editado: 'Se modificó', aceptado: 'Aceptado', rechazado: 'No aceptado' };
  async function historial(id) {
    let l; try { l = await DOVA.get(`/presupuestos/${id}/versiones`); } catch (e) { toast(e.message, 'error'); return; }
    X.modal(`Historial del presupuesto N.º ${id}`, `<div class="dova-pres-versiones">${l.map((v) => `<section><h3 class="dova-section-title">Versión ${v.version}: ${esc(MOTIVO[v.motivo])} ${v.porPaciente ? badge('Desde su celular', 'ok') : ''}</h3>
      <p class="dova-nota">${esc(v.quien)} · ${esc(X.fmtFechaHora(v.fecha))}${v.contenido.cuotas ? ` · prefiere ${num(v.contenido.cuotas)} cuotas` : ''}${v.contenido.nota ? ` · «${esc(v.contenido.nota)}»` : ''}</p>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><tbody>${v.contenido.items.map((i) => `<tr><td>${esc(i.descripcion)}${i.pieza ? ` · pieza ${esc(i.pieza)}` : ''}</td><td class="num">${fmtGs(i.cantidad * i.precio)}</td><td>${i.aceptado === undefined ? '' : i.aceptado ? badge('Aceptó', 'ok') : badge('No aceptó', 'atencion')}</td></tr>`).join('')}</tbody></table></div>
      <p class="dova-op-total">Total: <strong>${fmtGs(v.contenido.totalAceptado === undefined ? v.contenido.total : v.contenido.totalAceptado)}</strong></p></section>`).join('')}</div>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-primary" data-cerrar-modal>Cerrar</button></div>`, { ancho: 'ancho' });
  }

  function mostrarEnlace(r) {
    const box = X.modal('Mandar al paciente', `<p>Desde este enlace el paciente ve las piezas, elige los tratamientos y confirma con su nombre. Vale 30 días y es personal.</p>
      <div class="dova-ext-campo"><label for="pres-link">Enlace</label><input id="pres-link" readonly value="${esc(r.enlace)}"/></div>
      ${r.whatsapp ? '' : '<p class="dova-nota dova-nota-alerta">El paciente no tiene un celular válido o no acepta WhatsApp: copiá el enlace.</p>'}
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button><button type="button" class="dova-btn-secundario" data-copiar>Copiar enlace</button>${r.whatsapp ? '<button type="button" class="dova-btn-primary" data-wa>Abrir WhatsApp</button>' : ''}</div>`);
    box.querySelector('[data-copiar]').addEventListener('click', async () => { const i = box.querySelector('#pres-link'); try { await navigator.clipboard.writeText(i.value); toast('Enlace copiado', 'ok'); } catch (_e) { i.select(); toast('Copialo con Ctrl+C', 'info'); } });
    const w = box.querySelector('[data-wa]'); if (w) w.addEventListener('click', () => window.open(r.whatsapp, '_blank', 'noopener'));
  }

  // Simulación de cuotas que ve el paciente al revisar su presupuesto (no compromete a la clínica).
  async function configurarCuotas() {
    let f; try { f = await DOVA.get('/presupuestos/financiacion'); } catch (e) { toast(e.message, 'error'); return; }
    X.modalForm('Cuotas para el paciente', [
      { k: 'activa', label: 'Mostrar', tipo: 'bool', textoCheck: 'Mostrar cuotas estimadas al revisar su presupuesto' },
      { k: 'opciones', label: 'Cantidad de cuotas (separadas por coma)', tipo: 'texto', ayuda: 'Por ejemplo: 3, 6, 12' },
      { k: 'entrega', label: 'Entrega inicial (%)', tipo: 'numero', paso: '1' },
    ], { activa: f.activa, opciones: f.cuotas.join(', '), entrega: f.entrega }, async (d) => {
      await DOVA.put('/presupuestos/financiacion', { activa: !!d.activa, cuotas: String(d.opciones || '').split(/[,;\s]+/).filter(Boolean).map(Number), entrega: Number(d.entrega || 0) });
      toast('Cuotas guardadas', 'ok');
    }, { editando: true });
  }

  // Fotos y estudios (imágenes) de la ficha para mostrarle al paciente.
  async function pintarImagenes(cont, pacienteId, elegidas) {
    if (!puede('pacientes.clinical.view', 'historia_clinica.view')) { cont.innerHTML = ''; return; }
    const [fotos, est] = await Promise.all([DOVA.get(`/clinico/fotos/paciente/${pacienteId}`).catch(() => []), DOVA.get(`/clinico/estudios/paciente/${pacienteId}`).catch(() => [])]);
    const lista = [...(Array.isArray(fotos) ? fotos : []).map((x) => ({ tipo: 'foto', id: x.id, texto: `Foto ${esc(X.etiqueta(x.tipo || ''))} · ${fmtFecha(x.fecha)}` })),
      ...(Array.isArray(est) ? est : []).filter((x) => /^image\//.test(x.mime || '')).map((x) => ({ tipo: 'estudio', id: x.id, texto: `${esc(X.etiqueta(x.tipo || 'estudio'))} · ${fmtFecha(x.fecha)}` }))].slice(0, 40);
    if (!cont.isConnected) return;
    const si = new Set((elegidas || []).map((x) => `${x.tipo}:${x.id}`));
    cont.innerHTML = lista.length ? `<h3 class="dova-section-title">4. Imágenes que va a ver el paciente (opcional)</h3><div class="dova-pres-imgs">${lista.map((x) => `<label class="dova-check"><input type="checkbox" data-img="${x.tipo}:${x.id}" ${si.has(`${x.tipo}:${x.id}`) ? 'checked' : ''}/> ${x.texto}</label>`).join('')}</div>` : '';
  }

  // ------------------------------------------------------------ Nuevo / editar
  async function nuevo(c, ed = null) {
    const [trats, odos] = await Promise.all([X.catalogo('tratamientos', '/tratamientos').catch(() => []), X.opcionesOdontologos().catch(() => [])]);
    const activos = trats.filter((t) => t.activo !== false);
    const yo = (DOVA.usuarioActual() || {}).odontologoId;
    c.innerHTML = `
      <div class="dova-pres-cab"><h2 class="dova-view-title">${ed ? `Editar presupuesto N.º ${ed.id}` : 'Nuevo presupuesto'}</h2><button type="button" class="dova-btn-secundario" data-volver>Volver a la lista</button></div>
      <form data-pres-form novalidate>
        <h3 class="dova-section-title">1. Paciente</h3>
        <div class="dova-ext-form-grid">
          ${ed ? `<p class="dova-nota">${esc(`${ed.paciente_nombre} ${ed.paciente_apellido}`)}</p>` : DovaTurnos.campoPacienteHtml('pacienteId')}
          <div class="dova-ext-campo" data-ci-campo hidden><label for="pres-ci">C.I. del paciente *</label><input id="pres-ci" name="pacienteCi" maxlength="20" autocomplete="off" placeholder="Ej.: 4.123.456"/>
            <p class="dova-ext-ayuda">Este paciente no tiene la C.I. cargada. Es obligatoria para presupuestar y queda guardada en su ficha.</p></div>
          <p class="dova-nota" data-ci-actual hidden></p>
        </div>
        <h3 class="dova-section-title">2. Tratamientos</h3>
        <div class="dova-ext-tabla-wrap"><table class="dova-tabla dova-op-items"><thead><tr><th>Tratamiento *</th><th>Pieza</th><th>Cant.</th><th>Precio unit.</th><th>Subtotal</th><th>Opción</th><th></th></tr></thead><tbody data-items></tbody></table></div>
        <button type="button" class="dova-btn-secundario" data-agregar>+ Agregar tratamiento</button>
        <p class="dova-nota">«Opción»: poné el mismo número en los tratamientos entre los que el paciente elige uno (por ejemplo, 1 en implante y 1 en puente). La primera fila es la recomendada y la que suma.</p>
        <h3 class="dova-section-title">3. Condiciones</h3>
        <div class="dova-ext-form-grid">
          <div class="dova-ext-campo"><label for="pres-odonto">Odontólogo</label><select id="pres-odonto" name="odontologoId"><option value="">—</option>${odos.map(([id, n]) => `<option value="${id}" ${String(id) === String(ed ? ed.odontologo_id : yo) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
          <div class="dova-ext-campo"><label for="pres-venc">Válido hasta</label><input id="pres-venc" type="date" name="vencimiento" value="${ed && ed.vencimiento && ed.vencimiento >= hoy() ? ed.vencimiento : sumarDias(hoy(), 30)}"/></div>
          <div class="dova-ext-campo"><label for="pres-desc">Descuento (%)</label><input id="pres-desc" type="number" name="descuento" min="0" max="100" value="${ed ? num(ed.descuento) : 0}"/></div>
          <div class="dova-ext-campo dova-ext-campo-completo"><label for="pres-obs">Observaciones</label><textarea id="pres-obs" name="observaciones" rows="2" maxlength="1000">${ed ? esc(ed.observaciones || '') : ''}</textarea></div>
        </div>
        <div data-imagenes></div>
        <p class="dova-op-total">Total: <strong data-total>Gs. 0</strong></p>
        <p class="dova-pres-falta" data-falta></p>
        <p class="dova-error-text" data-error style="display:none"></p>
        <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-volver>Cancelar</button><button class="dova-btn-primary" data-guardar disabled>Guardar presupuesto</button></div>
      </form>`;
    const form = c.querySelector('[data-pres-form]');
    const tbody = form.querySelector('[data-items]');
    const campoCi = form.querySelector('[data-ci-campo]');
    const ciActual = form.querySelector('[data-ci-actual]');
    const st = { pacienteId: ed ? ed.paciente_id : null, tieneCi: !!ed };
    const cajaImg = form.querySelector('[data-imagenes]');
    c.querySelectorAll('[data-volver]').forEach((b) => b.addEventListener('click', () => lista(c)));

    const fila = (ini = null) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><select data-t required aria-label="Tratamiento"><option value="">Elegí un tratamiento…</option>${activos.map((t) => `<option value="${t.id}" data-p="${num(t.precio)}">${esc(t.nombre)}</option>`).join('')}</select></td>
        <td><input data-pieza maxlength="2" size="3" inputmode="numeric" aria-label="Pieza"/></td>
        <td><input data-cant type="number" min="1" value="1" style="width:64px" aria-label="Cantidad"/></td>
        <td><input data-precio data-monto type="number" min="0" step="1" value="0" style="width:120px" aria-label="Precio unitario"/></td>
        <td data-sub class="num">Gs. 0</td><td><input data-alt type="number" min="1" max="20" style="width:56px" aria-label="Número de grupo de opciones"/></td><td><button type="button" class="dova-btn-link dova-ext-peligro" data-quitar aria-label="Quitar">Quitar</button></td>`;
      tbody.appendChild(tr);
      const sel = tr.querySelector('[data-t]');
      if (ini) {
        // Un tratamiento escrito a mano o que ya no está en el catálogo se conserva como estaba.
        if (ini.tratamiento_id && [...sel.options].some((o) => o.value === String(ini.tratamiento_id))) sel.value = String(ini.tratamiento_id);
        else { const o = new Option(ini.descripcion, 'libre'); o.dataset.p = num(ini.precio_unitario); sel.add(o); sel.value = 'libre'; }
        sel.selectedOptions[0].dataset.desc = ini.descripcion;
        tr.querySelector('[data-pieza]').value = ini.pieza || ''; tr.querySelector('[data-cant]').value = num(ini.cantidad); tr.querySelector('[data-precio]').value = num(ini.precio_unitario); tr.querySelector('[data-alt]').value = ini.alternativa || '';
      }
      sel.addEventListener('change', () => { if (sel.value) tr.querySelector('[data-precio]').value = sel.selectedOptions[0].dataset.p; revisar(); });
      tr.querySelectorAll('input').forEach((i) => i.addEventListener('input', revisar));
      tr.querySelector('[data-quitar]').addEventListener('click', () => { tr.remove(); revisar(); });
    };
    const items = () => [...tbody.querySelectorAll('tr')].filter((tr) => tr.querySelector('[data-t]').value).map((tr) => {
      const sel = tr.querySelector('[data-t]');
      return { tratamientoId: sel.value === 'libre' ? undefined : Number(sel.value), descripcion: sel.selectedOptions[0].dataset.desc || sel.selectedOptions[0].textContent, alternativa: Number(tr.querySelector('[data-alt]').value) || undefined, pieza: tr.querySelector('[data-pieza]').value.trim() || undefined, cantidad: Number(tr.querySelector('[data-cant]').value || 1), precioUnitario: Number(tr.querySelector('[data-precio]').value || 0) };
    });
    // Lo que falta para poder guardar (el botón queda desactivado hasta completarlo).
    function revisar() {
      let s = 0; const grupos = new Set();
      tbody.querySelectorAll('tr').forEach((tr) => { const sub = Number(tr.querySelector('[data-cant]').value || 0) * Number(tr.querySelector('[data-precio]').value || 0); const g = tr.querySelector('[data-alt]').value; if (!g || !grupos.has(g)) s += sub; if (g) grupos.add(g); tr.querySelector('[data-sub]').textContent = fmtGs(sub); });
      form.querySelector('[data-total]').textContent = fmtGs(Math.round(s * (1 - Number(form.descuento.value || 0) / 100)));
      const falta = [];
      if (!st.pacienteId) falta.push('elegir el paciente');
      else if (!st.tieneCi && !form.pacienteCi.value.trim()) falta.push('cargar la C.I. del paciente');
      if (!items().length) falta.push('agregar al menos un tratamiento');
      const sinElegir = [...tbody.querySelectorAll('[data-t]')].some((x) => !x.value);
      if (items().length && sinElegir) falta.push('elegir el tratamiento de cada fila (o quitarla)');
      form.querySelector('[data-falta]').textContent = falta.length ? `Para guardar falta: ${falta.join(', ')}.` : '';
      form.querySelector('[data-guardar]').disabled = falta.length > 0;
      return falta;
    }
    if (!ed) DovaTurnos.activarBuscadorPaciente(form, async (id) => {
      st.pacienteId = id; st.tieneCi = false;
      campoCi.hidden = true; ciActual.hidden = true;
      try {
        const p = await DOVA.get(`/pacientes/${id}`);
        st.tieneCi = !!(p.ci && String(p.ci).trim());
        if (st.tieneCi) { ciActual.textContent = `C.I. ${p.ci}`; ciActual.hidden = false; } else { campoCi.hidden = false; form.pacienteCi.focus(); }
      } catch (e) { toast(e.message, 'error'); }
      pintarImagenes(cajaImg, id, []);
      revisar();
    }, { conAlta: true });
    if (!ed) form.querySelector('[data-buscar-pac]').addEventListener('input', () => { st.pacienteId = null; campoCi.hidden = true; ciActual.hidden = true; revisar(); });
    // Cerrar la ventana con un presupuesto a medio armar pregunta antes.
    window.DovaSinGuardar = async () => form.isConnected && !ed && items().length > 0;
    form.pacienteCi.addEventListener('input', revisar);
    form.descuento.addEventListener('input', revisar);
    form.querySelector('[data-agregar]').addEventListener('click', () => { fila(); revisar(); });
    if (ed) { ed.items.forEach((i) => fila(i)); pintarImagenes(cajaImg, ed.paciente_id, ed.imagenes); } else fila();
    revisar();

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const err = form.querySelector('[data-error]'); err.style.display = 'none';
      if (revisar().length) return;
      try {
        const imgs = [...cajaImg.querySelectorAll('[data-img]')].filter((x) => x.checked).map((x) => { const [tipo, id] = x.dataset.img.split(':'); return { tipo, id: Number(id) }; });
        const cuerpo = {
          items: items(), imagenes: cajaImg.querySelector('[data-img]') ? imgs : undefined,
          descuento: Number(form.descuento.value || 0), vencimiento: form.vencimiento.value || undefined,
          odontologoId: form.odontologoId.value ? Number(form.odontologoId.value) : undefined, observaciones: form.observaciones.value.trim() || undefined,
        };
        const p = ed ? await DOVA.put(`/presupuestos/${ed.id}`, { ...cuerpo, version: ed.version })
          : await DOVA.post('/presupuestos', { ...cuerpo, pacienteId: st.pacienteId, pacienteCi: st.tieneCi ? undefined : form.pacienteCi.value.trim() });
        toast(`Presupuesto N.º ${p.id} guardado`, 'ok');
        await lista(c);
        detalle(p.id, () => cargarTabla(c));
      } catch (e) { err.textContent = e.message; err.style.display = 'block'; }
    });
  }

  return { seccion, detalle: (id, alCambiar, nav) => { if (nav) navegar = nav; return detalle(id, alCambiar); } };
})();
window.DovaPresupuestos = DovaPresupuestos;

DovaPantallas.registrar('presupuestos', { dibujar: (contenedor, { navegar, params }) => DovaPresupuestos.seccion(contenedor, navegar, params) });
