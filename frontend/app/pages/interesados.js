/* Interesados: quien preguntó y todavía no es paciente.
   Tablero por etapa; al tocar uno se abre su historia, lo próximo que toca y el paso a paciente. */
const DovaInteresados = (() => {
  const X = DovaExt;
  const { esc, fmtFecha, fmtGs, puede, badge, toast, etiqueta } = X;
  const ABIERTAS = ['nuevo', 'contactado', 'decidiendo'];
  const st = { origen: '', responsable: '', texto: '' };

  const campos = (r, equipo, trats) => [
    { k: 'nombre', label: 'Nombre', req: true, max: 200 }, { k: 'telefono', label: 'Teléfono', max: 40 }, { k: 'email', label: 'Correo', max: 150 },
    { k: 'origen', label: 'Cómo llegó', tipo: 'select', req: true, opciones: r.origenes.map((o) => [o, etiqueta(o)]) },
    { k: 'interes', label: 'Qué busca', max: 200, ancho: 'completo' }, { k: 'tratamientoId', label: 'Tratamiento', tipo: 'select', opciones: trats.map((t) => [t.id, t.nombre]) },
    { k: 'responsableId', label: 'Quién lo sigue', tipo: 'select', opciones: equipo.map((u) => [u.id, u.nombre]) },
    { k: 'proximaFecha', label: 'Volver a contactar el', tipo: 'fecha' }, { k: 'proximaAccion', label: 'Qué hacer ese día', max: 200, ancho: 'completo' },
  ];
  const datos = (d) => ({ ...d, tratamientoId: d.tratamientoId ? Number(d.tratamientoId) : null, responsableId: d.responsableId ? Number(d.responsableId) : null, proximaFecha: d.proximaFecha || null });
  const catalogos = async () => { const [r, equipo, trats] = await Promise.all([DOVA.get('/interesados'), DOVA.get('/interesados/equipo'), DOVA.get('/tratamientos').catch(() => [])]); return { r, equipo, trats }; };

  // También se usa desde WhatsApp: nuevo({ nombre, telefono, origen, conversacionId }).
  async function nuevo(valores = {}, alGuardar) {
    const { r, equipo, trats } = await catalogos(); const { conversacionId, ...v } = valores;
    X.modalForm('Nuevo interesado', [...campos(r, equipo, trats), { k: 'nota', label: 'Nota', tipo: 'textarea', max: 1000, ancho: 'completo' }], { origen: 'whatsapp', ...v }, async (d) => {
      await DOVA.post('/interesados', { ...datos(d), conversacionId }); toast('Interesado guardado', 'ok'); if (alGuardar) alGuardar();
    }, { ancho: 'ancho' });
  }

  const tarjeta = (x) => `<button type="button" class="dova-int-tarjeta" data-int="${x.id}"><strong>${esc(x.nombre)}</strong>
      <span>${esc(x.tratamiento || x.interes || 'Sin detalle')}</span><span class="dova-nota">${esc(etiqueta(x.origen))} · ${fmtFecha(x.creadoEn)}${x.responsable ? ` · ${esc(x.responsable)}` : ''}</span>
      ${x.proximaFecha ? `<span>${badge(fmtFecha(x.proximaFecha), x.atrasado ? 'critica' : x.proximaFecha === X.hoy() ? 'atencion' : 'info')} ${esc(x.proximaAccion || 'Volver a contactar')}</span>` : ''}${x.motivoPerdido ? `<span class="dova-nota">${esc(x.motivoPerdido)}</span>` : ''}</button>`;

  async function ficha(id, navegar, recargar) {
    const x = await DOVA.get(`/interesados/${id}`); const otra = () => { recargar(); return ficha(id, navegar, recargar); }; const abierto = ABIERTAS.includes(x.etapa); const { etapas } = x;
    const box = X.modal(x.nombre, `<div class="dova-int-ficha"><p>${badge(etapas[x.etapa], x.etapa === 'paciente' ? 'ok' : x.etapa === 'perdido' ? 'critica' : 'info')} ${esc(x.tratamiento || '')}${x.tratamiento && x.interes ? ' · ' : ''}${esc(x.interes || '')}</p>
      <p class="dova-nota">${[x.telefono, x.email, etiqueta(x.origen), x.responsable && `lo sigue ${x.responsable}`].filter(Boolean).map(esc).join(' · ')}</p>
      ${x.proximaFecha ? `<p><strong>${fmtFecha(x.proximaFecha)}:</strong> ${esc(x.proximaAccion || 'Volver a contactar')}</p>` : ''}${x.motivoPerdido ? `<p>No siguió: ${esc(x.motivoPerdido)}</p>` : ''}
      ${x.yaPaciente ? `<p class="dova-nota-alerta">Hay una ficha con ese teléfono: ${esc(x.yaPaciente.nombre)}. <button type="button" class="dova-btn-link" data-vincular>Es la misma persona: vincular</button></p>` : ''}
      <div class="dova-ext-acciones dova-int-acciones">${x.telefono ? `<a class="dova-btn-link" href="tel:${esc(x.telefono.replace(/[^\d+]/g, ''))}">Llamar</a>` : ''}${x.whatsapp ? `<a class="dova-btn-link dova-link-wa" href="${esc(x.whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<button type="button" class="dova-btn-link" data-editar>Editar</button>
        ${abierto && puede('pacientes.create') ? '<button type="button" class="dova-btn-link" data-paciente>Ya es paciente</button>' : ''}${x.pacienteId ? '<button type="button" class="dova-btn-link" data-ver>Ver ficha</button>' : ''}<button type="button" class="dova-btn-link dova-ext-peligro" data-borrar>Eliminar</button></div>
      ${x.etapa === 'paciente' ? '' : `<div class="dova-ext-campo"><label for="int-etapa">Etapa</label><select id="int-etapa">${Object.entries(etapas).filter(([k]) => k !== 'paciente').map(([k, t]) => `<option value="${k}" ${k === x.etapa ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`}
      <form data-nota><div class="dova-ext-campo"><label for="int-nota">Qué pasó</label><textarea id="int-nota" rows="2" maxlength="1000" placeholder="Ej.: pidió precio de implante, le paso presupuesto el lunes"></textarea></div><button class="dova-btn-secundario">Agregar a la historia</button></form>
      <ul class="dova-int-historia">${x.actividad.map((a) => `<li><span class="dova-nota">${X.fmtFechaHora(a.creadoEn)}${a.usuario ? ` · ${esc(a.usuario)}` : ''}</span><p>${esc(a.texto)}</p></li>`).join('') || '<li class="dova-nota">Todavía no hay nada anotado.</li>'}</ul>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button></div></div>`, { ancho: 'ancho' });
    const en = (sel, ev, fn) => { const b = box.querySelector(sel); if (b) b.addEventListener(ev, async (e) => { try { await fn(e); } catch (ex) { toast(ex.message, 'error'); } }); };
    en('[data-nota]', 'submit', async (e) => { e.preventDefault(); const t = box.querySelector('#int-nota').value.trim(); if (!t) return; await DOVA.post(`/interesados/${id}/notas`, { texto: t, contactado: true }); await otra(); });
    en('#int-etapa', 'change', async (e) => {
      if (e.target.value !== 'perdido') { await DOVA.post(`/interesados/${id}/etapa`, { etapa: e.target.value }); await otra(); return; }
      X.modalForm('No siguió', [{ k: 'motivo', label: 'Por qué', req: true, max: 200, ancho: 'completo', ayuda: 'Ej.: le pareció caro, fue a otra clínica, no contestó más.' }], {}, async (d) => { await DOVA.post(`/interesados/${id}/etapa`, { etapa: 'perdido', motivo: d.motivo }); toast('Guardado', 'ok'); recargar(); });
    });
    en('[data-editar]', 'click', async () => { const { r, equipo, trats } = await catalogos(); X.modalForm('Editar interesado', campos(r, equipo, trats), x, async (d) => { await DOVA.put(`/interesados/${id}`, datos(d)); toast('Guardado', 'ok'); recargar(); }, { ancho: 'ancho', editando: true }); });
    en('[data-ver]', 'click', () => { X.cerrarModal(); navegar('paciente', String(x.pacienteId)); });
    en('[data-vincular]', 'click', async () => { await DOVA.post(`/interesados/${id}/paciente`, { pacienteId: x.yaPaciente.id }); X.cerrarModal(); toast('Vinculado con su ficha', 'ok'); recargar(); });
    en('[data-borrar]', 'click', async () => { if (!(await DovaTurnos.confirmar('Eliminar', `Se borran los datos y la historia de ${esc(x.nombre)}. No se puede deshacer.${x.pacienteId ? ' Su ficha de paciente no se toca.' : ''}`, 'Eliminar'))) return; await DOVA.del(`/interesados/${id}`); toast('Eliminado', 'ok'); recargar(); });
    en('[data-paciente]', 'click', () => {
      const p = x.nombre.split(' '); let igual = false;
      const f = X.modalForm('Crear su ficha de paciente', [{ k: 'nombre', label: 'Nombre', req: true, max: 100 }, { k: 'apellido', label: 'Apellido', req: true, max: 100 }, { k: 'ci', label: 'C.I.', max: 30 }], { nombre: p[0], apellido: p.slice(1).join(' ') }, async (d) => {
        try { const n = await DOVA.post(`/interesados/${id}/paciente`, { ...d, igual }); toast('Ficha creada', 'ok'); recargar(); setTimeout(() => navegar('paciente', String(n.pacienteId)), 0); } catch (ex) { if (ex.codigo === 'YA_PACIENTE') { igual = true; f.querySelector('[type=submit]').textContent = 'Crear otra ficha'; } throw ex; }
      }, { textoBoton: 'Crear ficha', extraHtml: '<p class="dova-nota">El teléfono, el correo y cómo llegó pasan a la ficha.</p>' });
    });
  }

  async function tablero(c, navegar) {
    const q = new URLSearchParams(Object.entries({ origen: st.origen, responsableId: st.responsable, texto: st.texto }).filter(([, v]) => v)).toString(); const [r, equipo] = await Promise.all([DOVA.get(`/interesados${q ? `?${q}` : ''}`), DOVA.get('/interesados/equipo')]); const recargar = () => tablero(c, navegar);
    const foco = c.querySelector('#int-q') === document.activeElement;
    c.innerHTML = `<div class="dova-ext-toolbar"><div><label for="int-q">Buscar</label> <input id="int-q" type="search" value="${esc(st.texto)}" placeholder="Nombre, teléfono o qué busca" autocomplete="off"/></div>
        <div><label for="int-or">Cómo llegó</label> <select id="int-or"><option value="">Todos</option>${r.origenes.map((o) => `<option value="${o}" ${o === st.origen ? 'selected' : ''}>${esc(etiqueta(o))}</option>`).join('')}</select></div>
        <div><label for="int-re">Quién lo sigue</label> <select id="int-re"><option value="">Todos</option>${equipo.map((u) => `<option value="${u.id}" ${String(u.id) === st.responsable ? 'selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select></div>
        <span class="dova-ext-toolbar-botones"><button type="button" class="dova-btn-primary" data-int-nuevo>+ Nuevo interesado</button></span></div>
      <div class="dova-int-tablero">${Object.entries(r.etapas).map(([k, t]) => { const l = r.items.filter((x) => x.etapa === k); return `<section class="dova-int-col"><h3>${t} <span class="dova-nota">${l.length}</span></h3><div data-col="${k}"></div></section>`; }).join('')}</div>
      ${st.texto ? '' : '<p class="dova-nota">De «Es paciente» y «No siguió» se ven los últimos 60 días. Los anteriores se encuentran buscando.</p>'}`;
    for (const k of Object.keys(r.etapas)) {
      const l = r.items.filter((x) => x.etapa === k); const col = c.querySelector(`[data-col="${k}"]`); let n = 0; if (!l.length) col.innerHTML = '<p class="dova-nota">Nadie en esta etapa.</p>';
      const mas = () => { const b = col.querySelector('[data-mas]'); if (b) b.remove(); col.insertAdjacentHTML('beforeend', l.slice(n, n + 50).map(tarjeta).join('')); n += 50; if (n < l.length) { col.insertAdjacentHTML('beforeend', `<button type="button" class="dova-btn-secundario" data-mas>Mostrar más (${l.length - n})</button>`); col.querySelector('[data-mas]').addEventListener('click', mas); } }; if (l.length) mas();
    }
    c.querySelector('.dova-int-tablero').addEventListener('click', (e) => { const b = e.target.closest('[data-int]'); if (b) ficha(b.dataset.int, navegar, recargar).catch((ex) => toast(ex.message, 'error')); });
    c.querySelector('[data-int-nuevo]').addEventListener('click', () => nuevo({ origen: 'otro' }, recargar).catch((ex) => toast(ex.message, 'error')));
    c.querySelector('#int-or').addEventListener('change', (e) => { st.origen = e.target.value; recargar(); }); c.querySelector('#int-re').addEventListener('change', (e) => { st.responsable = e.target.value; recargar(); });
    const iq = c.querySelector('#int-q'); let espera; iq.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(() => { st.texto = iq.value.trim(); recargar(); }, 350); }); if (foco) { iq.focus(); iq.setSelectionRange(iq.value.length, iq.value.length); }
    X.vivo(c, ['interesados'], recargar);
  }
  async function numeros(c, meses = 6) {
    const r = await DOVA.get(`/interesados/numeros?meses=${meses}`); const t = r.origenes.reduce((a, x) => ({ n: a.n + x.total, p: a.p + x.pacientes, g: a.g + x.cobrado }), { n: 0, p: 0, g: 0 });
    c.innerHTML = `<div class="dova-ext-toolbar"><div><label for="int-m">Llegaron en los últimos</label> <select id="int-m">${[3, 6, 12].map((m) => `<option value="${m}" ${m === meses ? 'selected' : ''}>${m} meses</option>`).join('')}</select></div></div>
      <div class="dova-ext-kpis">${DovaSeccionBase.kpi(t.n, 'Interesados')}${DovaSeccionBase.kpi(t.p, 'Se hicieron pacientes', { sub: t.n ? `${Math.round((t.p / t.n) * 100)}% del total` : '' })}${DovaSeccionBase.kpi(fmtGs(t.g), 'Pagaron desde entonces')}</div>
      <h3 class="dova-section-title">De dónde vienen</h3><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Cómo llegó</th><th>Interesados</th><th>Pacientes</th><th>No siguieron</th><th>Días hasta ser paciente</th><th>Pagaron</th></tr></thead><tbody>${r.origenes.map((x) => `<tr><td>${esc(etiqueta(x.origen))}</td><td>${x.total}</td><td>${x.pacientes} (${DovaAyudantes.fmtPct(x.porcentaje)})</td><td>${x.perdidos}</td><td>${x.dias === null ? '-' : x.dias}</td><td>${x.cobrado ? fmtGs(x.cobrado) : '-'}</td></tr>`).join('') || '<tr><td colspan="6" class="dova-vacio">Todavía no hay interesados en este período.</td></tr>'}</tbody></table></div>
      ${r.motivos.length ? `<h3 class="dova-section-title">Por qué no siguieron</h3><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Motivo</th><th>Cuántos</th></tr></thead><tbody>${r.motivos.map((m) => `<tr><td>${esc(m.motivo || 'Sin motivo')}</td><td>${m.n}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
    c.querySelector('#int-m').addEventListener('change', (e) => numeros(c, Number(e.target.value)));
  }
  async function seccion(root, { navegar, subInicial }) {
    root.innerHTML = '<h2 class="dova-view-title">Interesados</h2><p class="dova-subtitulo">Quien preguntó y todavía no es paciente. Las consultas de la página web entran solas.</p><div data-subs></div>';
    X.subPestanas(root.querySelector('[data-subs]'), [{ id: 'tablero', texto: 'Tablero', render: (c) => tablero(c, navegar) }, { id: 'numeros', texto: 'De dónde vienen', render: (c) => numeros(c) }], { inicial: subInicial });
  }
  return { seccion, nuevo };
})();
window.DovaInteresados = DovaInteresados;
DovaPantallas.registrar('interesados', { dibujar: (contenedor, { navegar }) => DovaInteresados.seccion(contenedor, { navegar }) });
