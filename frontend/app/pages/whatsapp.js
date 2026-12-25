/* WhatsApp: bandeja de conversaciones (API oficial de Meta).
   Lista a la izquierda y conversación a la derecha; en el celular, una por vez.
   Se actualiza sola (tiempo real) sin perder lo que se está escribiendo. */
const DovaWhatsapp = (() => {
  const X = DovaExt;
  const { esc, puede, badge, toast } = X;
  const CAT = { turno: 'Turno', pago: 'Pago', presupuesto: 'Presupuesto', urgencia: 'Urgencia', reclamo: 'Reclamo', precio: 'Precio', otro: 'Sin clasificar' };
  const VISTAS = [['abiertas', 'Abiertas'], ['sin_contestar', 'Sin contestar'], ['mias', 'Mías'], ['pendientes', 'Pendientes'], ['cerradas', 'Cerradas']];
  let st = null;

  const hace = (f) => { const m = Math.max(0, Math.round((Date.now() - new Date(f).getTime()) / 60000)); return m < 1 ? 'ahora' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : new Date(f).toLocaleDateString('es-PY', { day: 'numeric', month: 'short' }); };
  const tel = (t) => { const m = /^595(9\d{2})(\d{3})(\d{3})$/.exec(t || ''); return m ? `0${m[1]} ${m[2]} ${m[3]}` : `+${t}`; };
  const nombre = (c) => c.paciente || c.perfil || tel(c.telefono);

  async function seccion(root, navegar) {
    const cfg = await DOVA.get('/bandeja/config'); const equipo = await DOVA.get('/bandeja/equipo').catch(() => []);
    st = { root, navegar, cfg, equipo, vista: 'abiertas', q: '', categoria: '', id: null, firma: '' }; const mio = st;
    root.innerHTML = `<div class="wab-cab"><h2 class="dova-view-title">WhatsApp</h2>${puede('clinica.config.manage') ? '<button type="button" class="dova-btn-secundario" data-wab-cfg>Configurar</button>' : ''}</div>
      ${cfg.conectado && cfg.recibe ? '' : `<p class="dova-nota dova-nota-alerta">${cfg.conectado ? 'Falta conectar la recepción de mensajes en el servidor (WHATSAPP_APP_SECRET y el webhook de Meta).' : 'WhatsApp Business no está conectado en esta clínica: todavía no se pueden recibir ni responder mensajes desde acá. Lo conecta DOVA desde su panel.'}</p>`}
      <div class="wab" data-wab><div class="wab-lista"><div class="wab-filtros"><label class="dova-solo-lector" for="wab-q">Buscar</label><input id="wab-q" type="search" placeholder="Nombre o teléfono" autocomplete="off"/><label class="dova-solo-lector" for="wab-cat">Clasificación</label><select id="wab-cat"><option value="">Todas</option>${Object.entries(CAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="wab-vistas" role="group" aria-label="Ver">${VISTAS.map(([k, v]) => `<button type="button" data-vista="${k}" aria-pressed="${k === 'abiertas'}">${v}<span data-n="${k}"></span></button>`).join('')}</div><ul data-lista></ul></div><div class="wab-charla" data-charla><p class="dova-vacio">Elegí una conversación.</p></div></div>`;
    let t = null; root.querySelector('#wab-q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { mio.q = e.target.value.trim(); lista(mio); }, 300); });
    root.querySelector('#wab-cat').addEventListener('change', (e) => { mio.categoria = e.target.value; lista(mio); });
    root.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => { mio.vista = b.dataset.vista; root.querySelectorAll('[data-vista]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); lista(mio); }));
    root.querySelector('[data-lista]').addEventListener('click', (e) => { const b = e.target.closest('[data-conv]'); if (b) abrir(mio, Number(b.dataset.conv)); });
    const bc = root.querySelector('[data-wab-cfg]'); if (bc) bc.addEventListener('click', () => configurar(mio));
    await lista(mio); if (window.DovaVivo) DovaVivo.vivo(root.querySelector('[data-wab]'), ['wa_conversaciones'], async () => { await lista(mio); if (mio.id) await refrescar(mio); }, { siempre: true });
  }
  async function lista(s) {
    const q = new URLSearchParams({ vista: s.vista, ...(s.q ? { q: s.q } : {}), ...(s.categoria ? { categoria: s.categoria } : {}) }); const ul = s.root.querySelector('[data-lista]'); if (!ul) return;
    let r; try { r = await DOVA.get(`/bandeja?${q}`); } catch (e) { ul.innerHTML = `<li class="dova-error-text">${esc(e.message)}</li>`; return; } if (!ul.isConnected) return;
    for (const [k, n] of [['sin_contestar', r.totales.sinContestar], ['mias', r.totales.mias], ['pendientes', r.totales.pendientes]]) s.root.querySelector(`[data-n="${k}"]`).textContent = n ? ` ${n}` : '';
    ul.innerHTML = r.conversaciones.map((c) => `<li><button type="button" data-conv="${c.id}" class="${c.id === s.id ? 'activa' : ''} ${c.noLeidos ? 'nueva' : ''}"><span class="wab-fila"><strong>${esc(nombre(c))}</strong><time>${hace(c.ultimoEn)}</time></span><span class="wab-fila"><span class="wab-texto">${esc(c.ultimoTexto || '')}</span>${c.noLeidos ? `<span class="wab-n" aria-label="${c.noLeidos} sin leer">${c.noLeidos}</span>` : ''}</span>
      <span class="wab-chips">${c.categoria === 'urgencia' ? badge('Urgencia', 'critica') : c.categoria !== 'otro' ? badge(CAT[c.categoria], 'info') : ''}${c.esperaDesde ? badge(`Espera hace ${hace(c.esperaDesde)}`, Date.now() - new Date(c.esperaDesde) > s.cfg.avisarMin * 60000 ? 'critica' : 'atencion') : ''}${c.asignado ? `<span class="dova-nota">${esc(c.asignado)}</span>` : ''}</span></button></li>`).join('') || '<li class="dova-vacio">No hay conversaciones acá.</li>';
  }

  const ESTADO_MSG = { enviando: 'Enviando', enviado: 'Enviado', entregado: 'Entregado', leido: 'Leído', fallo: 'No salió' };
  function mensajeHtml(m) {
    const media = m.media ? `<button type="button" class="dova-btn-link" data-archivo="${esc(m.id)}">${esc({ image: 'Ver imagen', audio: 'Escuchar audio', video: 'Ver video', document: m.mediaNombre || 'Abrir documento' }[m.tipo] || 'Abrir archivo')}</button>` : '';
    return `<div class="wab-m ${m.direccion}${m.tipo === 'aviso' ? ' aviso' : ''}">${media}${m.texto ? `<p>${esc(m.texto)}</p>` : ''}<small>${m.direccion === 'saliente' ? `${m.automatico ? 'Automático' : esc(m.usuario || '')} · ` : ''}${esc(X.fmtFechaHora(m.fecha))}${m.direccion === 'saliente' && m.tipo !== 'aviso' ? ` · ${ESTADO_MSG[m.estado] || ''}` : ''}${m.error ? `: ${esc(m.error)}` : ''}</small></div>`;
  }
  async function refrescar(s) {
    let c; try { c = await DOVA.get(`/bandeja/${s.id}`); } catch (_e) { return; } if (s.id !== c.id) return; const caja = s.root.querySelector('[data-mensajes]'); if (!caja) return;
    const firma = JSON.stringify(c.mensajes.map((m) => [m.id, m.estado])); if (firma !== s.firma) pintarMensajes(s, c); const env = s.root.querySelector('[data-puede]'); if (env && (env.dataset.puede === '1') !== !!c.puedeEscribir) pintar(s, c);
  }
  function pintarMensajes(s, c) {
    const caja = s.root.querySelector('[data-mensajes]'); s.firma = JSON.stringify(c.mensajes.map((m) => [m.id, m.estado])); s.ultimoId = c.mensajes.filter((m) => /^\d+$/.test(m.id)).reduce((a, m) => Math.max(a, Number(m.id)), 0);
    caja.innerHTML = c.mensajes.map(mensajeHtml).join('') || '<p class="dova-vacio">Sin mensajes.</p>'; caja.scrollTop = caja.scrollHeight;
  }
  async function abrir(s, id) {
    s.id = id; s.root.querySelector('[data-wab]').classList.add('abierta'); const cont = s.root.querySelector('[data-charla]'); cont.innerHTML = X.cargando;
    let c; try { c = await DOVA.get(`/bandeja/${id}`); } catch (e) { cont.innerHTML = `<p class="dova-error-text">${esc(e.message)}</p>`; return; } if (s.id !== id) return; pintar(s, c); lista(s);
  }
  function pintar(s, c) {
    const cont = s.root.querySelector('[data-charla]'); const antes = cont.querySelector('#wab-texto'); const escrito = antes && Number(cont.dataset.id) === c.id ? antes.value : ''; cont.dataset.id = c.id;
    cont.innerHTML = `<header><button type="button" class="dova-btn-link wab-volver" data-volver>Volver</button><div class="wab-quien"><strong>${esc(nombre(c))}</strong><span class="dova-nota">${esc(tel(c.telefono))}${c.numeroDe ? ` · al número de ${esc(c.numeroDe)}` : ''}</span></div>
        <div class="wab-acc">${c.pacienteId ? '<button type="button" class="dova-btn-link" data-ficha>Ver ficha</button>' : ''}${puede('tareas.manage') ? '<button type="button" class="dova-btn-link" data-tarea>Crear tarea</button>' : ''}${!c.pacienteId && puede('interesados.manage') ? '<button type="button" class="dova-btn-link" data-interesado>Guardar como interesado</button>' : ''}<button type="button" class="dova-btn-link" data-vincular>${c.pacienteId ? 'Cambiar paciente' : 'Vincular paciente'}</button></div></header>
      ${!c.pacienteId && c.candidatos.length ? `<div class="wab-cand">Puede ser: ${c.candidatos.map((p) => `<button type="button" class="dova-btn-link" data-es="${p.id}">${esc(p.nombre)}</button>`).join('')}</div>` : ''}
      <div class="wab-datos"><div><label for="wab-asig">Atiende</label><select id="wab-asig"><option value="">Nadie</option>${s.equipo.map((u) => `<option value="${u.id}" ${u.id === c.asignadoA ? 'selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select></div><div><label for="wab-clas">Tema</label><select id="wab-clas">${Object.entries(CAT).map(([k, v]) => `<option value="${k}" ${k === c.categoria ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div><label for="wab-est">Estado</label><select id="wab-est">${[['abierta', 'Abierta'], ['pendiente', 'Pendiente'], ['cerrada', 'Cerrada']].map(([k, v]) => `<option value="${k}" ${k === c.estado ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
      <div class="wab-mensajes" data-mensajes tabindex="0" aria-label="Mensajes"></div>
      <div data-puede="${c.puedeEscribir ? 1 : 0}">${c.puedeEscribir ? '<form class="wab-form" data-responder><label class="dova-solo-lector" for="wab-texto">Mensaje</label><textarea id="wab-texto" rows="2" maxlength="4000" placeholder="Escribí tu respuesta"></textarea><button type="submit" class="dova-btn-primary">Enviar</button></form><p class="dova-error-text" data-error hidden></p>'
        : `<p class="dova-nota dova-nota-alerta">Pasaron más de 24 horas desde su último mensaje: WhatsApp no deja escribirle hasta que responda. <a href="https://wa.me/${esc(c.telefono)}" target="_blank" rel="noopener">Escribirle desde mi WhatsApp</a></p>`}</div>`;
    pintarMensajes(s, c); const en = (sel, ev, fn) => { const b = cont.querySelector(sel); if (b) b.addEventListener(ev, fn); };
    const cambiar = async (d, ok) => { try { pintar(s, await DOVA.patch(`/bandeja/${c.id}`, d)); if (ok) toast(ok, 'ok'); lista(s); } catch (e) { toast(e.message, 'error'); } };
    en('[data-volver]', 'click', () => { s.id = null; s.root.querySelector('[data-wab]').classList.remove('abierta'); }); en('[data-ficha]', 'click', () => s.navegar('paciente', String(c.pacienteId)));
    en('#wab-asig', 'change', (e) => cambiar({ asignadoA: e.target.value ? Number(e.target.value) : null }, 'Conversación asignada')); en('#wab-clas', 'change', (e) => cambiar({ categoria: e.target.value })); en('#wab-est', 'change', (e) => cambiar({ estado: e.target.value }));
    cont.querySelectorAll('[data-es]').forEach((b) => b.addEventListener('click', () => cambiar({ pacienteId: Number(b.dataset.es) }, 'Paciente vinculado')));
    en('[data-vincular]', 'click', () => { const box = X.modal('Vincular con un paciente', `<form class="dova-ext-modal-form">${DovaTurnos.campoPacienteHtml('pacienteId')}<div class="dova-modal-actions">${c.pacienteId ? '<button type="button" class="dova-btn-secundario" data-quitar>Quitar vínculo</button>' : ''}<button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button></div></form>`); DovaTurnos.activarBuscadorPaciente(box, (id) => { X.cerrarModal(); cambiar({ pacienteId: Number(id) }, 'Paciente vinculado'); }); const q = box.querySelector('[data-quitar]'); if (q) q.addEventListener('click', () => { X.cerrarModal(); cambiar({ pacienteId: null }); }); });
    en('[data-interesado]', 'click', () => { const ult = c.mensajes.filter((m) => m.direccion === 'entrante').slice(-1)[0]; DovaInteresados.nuevo({ nombre: c.perfil || '', telefono: tel(c.telefono), origen: 'whatsapp', interes: ult && ult.texto ? ult.texto.slice(0, 200) : '', conversacionId: c.id }).catch((e) => toast(e.message, 'error')); });
    en('[data-tarea]', 'click', () => X.modalForm('Crear tarea', [{ k: 'titulo', label: 'Qué hay que hacer', req: true, max: 200, ancho: 'completo' }, { k: 'asignadoA', label: 'Quién', tipo: 'select', opciones: s.equipo.map((u) => [u.id, u.nombre]) }, { k: 'vencimiento', label: 'Para cuándo', tipo: 'fecha' }], { titulo: `Responder a ${nombre(c)} (WhatsApp)`, vencimiento: X.hoy(), asignadoA: c.asignadoA || '' }, async (d) => { const ult = c.mensajes.filter((m) => m.direccion === 'entrante').slice(-1)[0]; await DOVA.post('/seguimiento/tareas', { titulo: d.titulo, asignadoA: d.asignadoA ? Number(d.asignadoA) : undefined, vencimiento: d.vencimiento || undefined, pacienteId: c.pacienteId || undefined, descripcion: ult && ult.texto ? `Escribió por WhatsApp: «${ult.texto.slice(0, 400)}»` : undefined }); toast('Tarea creada', 'ok'); }));
    cont.querySelector('[data-mensajes]').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-archivo]'); if (!b) return; b.disabled = true;
      try { const r = await DOVA.request(`/bandeja/${c.id}/archivo/${b.dataset.archivo}`, { raw: true }); if (!r.ok) throw new Error('WhatsApp ya no tiene este archivo'); const blob = await r.blob(); const url = URL.createObjectURL(blob);
        const el = document.createElement(/^image/.test(blob.type) ? 'img' : /^audio/.test(blob.type) ? 'audio' : /^video/.test(blob.type) ? 'video' : 'a'); if (el.tagName === 'A') { el.href = url; el.download = b.textContent; el.textContent = `Descargar ${b.textContent}`; } else { el.src = url; if (el.tagName !== 'IMG') el.controls = true; else el.alt = 'Imagen que mandó'; } el.className = 'wab-media'; b.replaceWith(el);
      } catch (ex) { toast(ex.message, 'error'); b.disabled = false; }
    });
    const f = cont.querySelector('[data-responder]'); if (!f) return; const ta = f.querySelector('textarea'); ta.value = escrito;
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(hover: hover)').matches) { e.preventDefault(); f.requestSubmit(); } });
    let igual = false; f.addEventListener('submit', async (e) => {
      e.preventDefault(); const err = cont.querySelector('[data-error]'); err.hidden = true; const texto = ta.value.trim(); if (!texto) return; const b = f.querySelector('button'); b.disabled = true;
      try { const n = await DOVA.post(`/bandeja/${c.id}/responder`, { texto, ultimoId: s.ultimoId, igual }); ta.value = ''; pintar(s, n); s.root.querySelector('#wab-texto').focus(); lista(s); } catch (ex) { err.textContent = ex.message; err.hidden = false; b.disabled = false; if (ex.codigo === 'YA_CONTESTADA') { igual = true; b.textContent = 'Enviar igual'; refrescar(s); } }
    });
  }
  function configurar(s) {
    X.modalForm('Configurar WhatsApp', [{ k: 'avisarMin', label: 'Avisar si nadie contesta en (minutos)', tipo: 'numero', req: true, min: 5, paso: '1' }, { k: 'auto', label: 'Fuera de horario', tipo: 'bool', textoCheck: 'Responder solo, una vez por conversación' }, { k: 'texto', label: 'Respuesta automática', tipo: 'textarea', filas: 4, ancho: 'completo', max: 1000 }],
      { avisarMin: s.cfg.avisarMin, auto: s.cfg.auto, texto: s.cfg.texto || 'Gracias por escribirnos. Ahora estamos cerrados; te respondemos apenas abramos. Si es una urgencia, llamanos.' }, async (d) => { s.cfg = await DOVA.put('/bandeja/config', { avisarMin: Number(d.avisarMin), auto: !!d.auto, texto: d.texto || '' }); toast('Configuración guardada', 'ok'); }, { editando: true, extraHtml: '<p class="dova-nota">El horario es el de la página web de la clínica. La respuesta automática no cuenta como contestada.</p>' });
  }
  return { seccion };
})();
window.DovaWhatsapp = DovaWhatsapp;
DovaPantallas.registrar('whatsapp', { dibujar: (contenedor, { navegar }) => DovaWhatsapp.seccion(contenedor, navegar) });
