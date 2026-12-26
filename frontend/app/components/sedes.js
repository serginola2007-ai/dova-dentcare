/* Sucursales: el selector de arriba (en cuál estoy trabajando) y la pantalla para administrarlas.
   La elegida viaja en cada pedido (api.js, cabecera X-DOVA-Sede) y la valida el servidor. Sin sucursales no se ve nada. */
const DovaSedes = (() => {
  const X = DovaExt;
  const { esc, badge, toast, puede, fmtGs, fmtFecha } = X;
  const DIAS = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [0, 'Dom']];

  // Cambiar de sucursal vuelve a cargar la pantalla: ninguna ventana queda mostrando datos de la anterior.
  function cambiar(id) { DOVA.elegirSede(id); let w = window; try { if (window.top.DovaSedes) w = window.top; } catch (_e) { /* */ } w.location.reload(); }
  async function iniciar() {
    if (window.DovaSoporte && DovaSoporte.modo() === 'panel') return; let r; try { r = await DOVA.get('/sedes/mias'); } catch (_e) { return; }
    if (DOVA.sedeElegida() && r.actual !== DOVA.sedeElegida()) DOVA.elegirSede(null); if (!r.sedes.length) return; let lugar = null; for (let i = 0; i < 40 && !lugar; i += 1) { lugar = document.querySelector('.win-bandeja'); if (!lugar) await new Promise((ok) => { setTimeout(ok, 100); }); } if (!lugar || lugar.querySelector('[data-sede]')) return;
    if (r.sedes.length === 1) { lugar.insertAdjacentHTML('afterbegin', `<span class="win-sede" data-sede title="Sucursal">${esc(r.sedes[0].nombre)}</span>`); return; }
    lugar.insertAdjacentHTML('afterbegin', `<select class="win-sede" data-sede aria-label="Sucursal en la que estás trabajando" title="Sucursal en la que estás trabajando"><option value="">${r.limitada ? 'Mis sucursales' : 'Todas las sucursales'}</option>${r.sedes.map((s) => `<option value="${s.id}" ${s.id === r.actual ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select>`);
    lugar.querySelector('[data-sede]').addEventListener('change', (e) => cambiar(Number(e.target.value) || null));
  }

  // Dice de qué es lo que se está viendo cuando hay una sucursal elegida. En «Todas», o sin sucursales, no agrega nada.
  let mias = null; const cuales = () => { if (!mias) { mias = DOVA.get('/sedes/mias').catch(() => ({ sedes: [] })); setTimeout(() => { mias = null; }, 60000); } return mias; };
  const TEXTO = {
    pacientes: (n) => `Estás viendo ${n}: sus turnos y los pacientes que se atendieron ahí la última vez.`,
    informe: (n) => `Solo ${n}. Turnos, cobros y caja son los de la sucursal; facturas, presupuestos y pacientes nuevos, los de los pacientes que se atienden ahí.`,
    clinica: (n) => `Estos datos son de toda la clínica, no solo de ${n}.`,
  };
  const aviso = (tipo) => `<p class="dova-nota" data-alcance="${tipo}" hidden></p>`;
  async function nombrar(root) {
    const l = [...root.querySelectorAll('[data-alcance]')]; if (!l.length) return; const r = await cuales(); if (!r.sedes.length) return;
    const n = r.actual ? r.sedes.filter((s) => s.id === r.actual) : r.limitada ? r.sedes : []; if (n.length) l.forEach((p) => { p.textContent = TEXTO[p.dataset.alcance](n.map((s) => s.nombre).join(' y ')); p.hidden = false; });
  }
  // Envuelve una pestaña: la aclaración queda arriba aunque la pestaña se vuelva a dibujar.
  const conAlcance = (tipo, fn) => (c, ...a) => { c.innerHTML = `${aviso(tipo)}<div></div>`; nombrar(c); return fn(c.lastElementChild, ...a); };

  // ---------- Pantalla
  const campos = [{ k: 'nombre', label: 'Nombre', req: true, max: 80 }, { k: 'direccion', label: 'Dirección', max: 200, ancho: 'completo' }, { k: 'telefono', label: 'Teléfono', max: 40 }];
  async function sucursales(c) {
    const r = await DOVA.get('/sedes'); const ir = () => sucursales(c); const primera = !r.sedes.length;
    const nueva = () => X.modalForm(primera ? 'Agregar la segunda sucursal' : 'Nueva sucursal', primera ? [{ k: 'actualNombre', label: 'Nombre de la que ya funciona', req: true, max: 80, ayuda: 'Se queda con todo lo cargado hasta hoy: turnos, caja, stock y sillones.' }, { k: 'actualDireccion', label: 'Su dirección', max: 200 }, { ...campos[0], label: 'Nombre de la nueva' }, { ...campos[1], label: 'Dirección de la nueva' }, { ...campos[2], label: 'Teléfono de la nueva' }] : campos, {}, async (d) => {
      const { actualNombre, actualDireccion, ...n } = d; await DOVA.post('/sedes', primera ? { ...n, actual: { nombre: actualNombre, direccion: actualDireccion } } : n); toast('Sucursal creada', 'ok'); if (primera) cambiar(null); else ir();
    }, { textoBoton: 'Crear' });
    if (primera) { c.innerHTML = '<p>La clínica trabaja hoy en un solo lugar. Si abrís otro, agregalo acá.</p><ul class="dova-lista-simple"><li><strong>Cada sucursal tiene</strong> su agenda, sus sillones, su caja y su stock.</li><li><strong>Comparten</strong> los pacientes con su historia, los precios, los profesionales y los informes de toda la clínica.</li><li>Podés dejar a cada persona en una sola sucursal, o en varias.</li></ul><p class="dova-nota">Una vez creada, una sucursal se puede desactivar pero no borrar, para que sus registros no se pierdan.</p><button type="button" class="dova-btn-primary" data-nueva>+ Agregar otra sucursal</button>'; c.querySelector('[data-nueva]').addEventListener('click', nueva); return; }
    c.innerHTML = `<div class="dova-ext-toolbar"><span></span><span class="dova-ext-toolbar-botones"><button type="button" class="dova-btn-secundario" data-tras>Trasladar insumos</button><button type="button" class="dova-btn-primary" data-nueva>+ Nueva sucursal</button></span></div><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Sucursal</th><th>Dirección</th><th>Sillones</th><th></th></tr></thead><tbody>${r.sedes.map((s) => `<tr><td><strong>${esc(s.nombre)}</strong> ${s.principal ? badge('Principal', 'info') : ''} ${s.activa ? '' : badge('Inactiva', 'atencion')}</td><td>${esc(s.direccion || '-')}<div class="dova-nota">${esc(s.telefono || '')}</div></td><td>${s.sillones || (s.activa ? badge('Sin sillones', 'atencion') : '0')}</td><td class="dova-ext-acciones"><button type="button" class="dova-btn-link" data-ed="${s.id}">Editar</button>${s.principal ? '' : ` <button type="button" class="dova-btn-link" data-act="${s.id}">${s.activa ? 'Desactivar' : 'Activar'}</button>`}</td></tr>`).join('')}</tbody></table></div><p class="dova-nota">Los sillones se cargan en Clínica → Sillones y días bloqueados, con la sucursal elegida arriba.</p>`;
    const de = (id) => r.sedes.find((s) => s.id === Number(id)); c.querySelector('[data-nueva]').addEventListener('click', nueva); c.querySelector('[data-tras]').addEventListener('click', () => trasladar(r.sedes.filter((s) => s.activa)));
    c.querySelectorAll('[data-ed]').forEach((b) => b.addEventListener('click', () => { const s = de(b.dataset.ed); X.modalForm('Editar sucursal', campos, s, async (d) => { await DOVA.put(`/sedes/${s.id}`, d); toast('Guardado', 'ok'); ir(); }, { editando: true }); }));
    c.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => { const s = de(b.dataset.act); if (s.activa && !await DovaTurnos.confirmar(`¿Desactivar ${esc(s.nombre)}?`, 'Deja de aparecer para trabajar y sus sillones quedan inactivos. Sus registros se conservan.', 'Desactivar')) return; try { await DOVA.put(`/sedes/${s.id}`, { nombre: s.nombre, direccion: s.direccion, telefono: s.telefono, activa: !s.activa }); toast('Guardado', 'ok'); ir(); } catch (e) { toast(e.message, 'error'); } }));
  }
  async function trasladar(sedes) {
    const ins = await DOVA.get('/inventario/insumos'); const op = sedes.map((s) => [s.id, s.nombre]);
    X.modalForm('Trasladar insumos', [{ k: 'insumoId', label: 'Insumo', tipo: 'select', req: true, opciones: ins.map((i) => [i.id, i.nombre]), ancho: 'completo' }, { k: 'desde', label: 'Sale de', tipo: 'select', req: true, opciones: op }, { k: 'hasta', label: 'Va a', tipo: 'select', req: true, opciones: op }, { k: 'cantidad', label: 'Cantidad', tipo: 'numero', req: true }], {}, async (d) => { await DOVA.post('/sedes/trasladar', { insumoId: Number(d.insumoId), desde: Number(d.desde), hasta: Number(d.hasta), cantidad: d.cantidad }); toast('Traslado registrado', 'ok'); }, { textoBoton: 'Trasladar', extraHtml: '<p class="dova-nota">Primero se mueve lo que vence antes. No cuenta como uso ni como compra.</p>' });
  }
  const vacio = '<p class="dova-vacio">Primero agregá otra sucursal.</p>';
  async function profesionales(c) {
    const r = await DOVA.get('/sedes'); if (!r.sedes.length) { c.innerHTML = vacio; return; } const act = r.sedes.filter((s) => s.activa); const op = (v, extra) => `${extra || ''}${act.map((s) => `<option value="${s.id}" ${s.id === v ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}`;
    c.innerHTML = `<p class="dova-nota">Dónde atiende cada profesional. Los turnos nuevos, también los de la página web, caen en la sucursal de ese día. Si el turno lleva un sillón, manda el sillón.</p><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Profesional</th><th>Sucursal habitual</th>${DIAS.map(([, t]) => `<th>${t}</th>`).join('')}<th></th></tr></thead><tbody>${r.odontologos.map((o) => `<tr data-o="${o.id}"><td>${esc(o.nombre)}</td><td><select data-hab aria-label="Sucursal habitual de ${esc(o.nombre)}">${op(o.sedeId)}</select></td>${DIAS.map(([k, t]) => `<td><select data-dia="${k}" aria-label="${t}, ${esc(o.nombre)}">${op((o.dias || {})[k], '<option value="">Igual</option>')}</select></td>`).join('')}<td><button type="button" class="dova-btn-link" data-g>Guardar</button></td></tr>`).join('')}</tbody></table></div>`;
    c.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', async () => { const tr = b.closest('tr'); const dias = {}; tr.querySelectorAll('[data-dia]').forEach((s) => { if (s.value) dias[s.dataset.dia] = Number(s.value); }); try { const x = await DOVA.put(`/sedes/odontologos/${tr.dataset.o}`, { sedeId: Number(tr.querySelector('[data-hab]').value), dias }); toast(x.turnosEnOtra ? `Guardado. Tiene ${x.turnosEnOtra} turno${x.turnosEnOtra === 1 ? '' : 's'} ya dado${x.turnosEnOtra === 1 ? '' : 's'} en otra sucursal: no se movieron.` : 'Guardado', x.turnosEnOtra ? 'info' : 'ok'); } catch (e) { toast(e.message, 'error'); } }));
  }
  async function personas(c) {
    const r = await DOVA.get('/sedes'); if (!r.sedes.length) { c.innerHTML = vacio; return; } const act = r.sedes.filter((s) => s.activa);
    c.innerHTML = `<p class="dova-nota">Sin marcar ninguna, la persona trabaja en todas. Si marcás, solo ve la agenda, la caja y el stock de esas. Las fichas de pacientes son de toda la clínica.</p><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Persona</th>${act.map((s) => `<th>${esc(s.nombre)}</th>`).join('')}<th></th></tr></thead><tbody>${r.usuarios.map((u) => `<tr data-u="${u.id}"><td>${esc(u.nombre)}<div class="dova-nota">${esc(u.rol || '')}${u.sedes.length ? '' : ' · todas'}</div></td>${act.map((s) => `<td><input type="checkbox" value="${s.id}" ${u.sedes.includes(s.id) ? 'checked' : ''} aria-label="${esc(u.nombre)} en ${esc(s.nombre)}"/></td>`).join('')}<td><button type="button" class="dova-btn-link" data-g>Guardar</button></td></tr>`).join('')}</tbody></table></div>`;
    c.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', async () => { const tr = b.closest('tr'); try { await DOVA.put(`/sedes/usuarios/${tr.dataset.u}`, { sedes: [...tr.querySelectorAll('input:checked')].map((i) => Number(i.value)) }); toast('Guardado', 'ok'); personas(c); } catch (e) { toast(e.message, 'error'); } }));
  }
  async function comparar(c, f = {}) {
    const r = await DOVA.get(`/sedes/comparar${f.desde ? `?desde=${f.desde}&hasta=${f.hasta}` : ''}`); if (!r.sedes.length) { c.innerHTML = vacio; return; }
    const F = [['Cobrado', (x) => fmtGs(x.cobrado)], ['Turnos atendidos', (x) => x.atendidos], ['Pacientes atendidos', (x) => x.pacientes], ['Horas de atención', (x) => x.horas.toLocaleString('es-PY')], ['Faltas', (x) => `${x.faltas}${x.faltasPct === null ? '' : ` (${x.faltasPct.toLocaleString('es-PY')} %)`}`], ['Turnos cancelados', (x) => x.cancelados], ['Insumos usados', (x) => fmtGs(x.insumosUsados)], ['Stock hoy, a precio de compra', (x) => fmtGs(x.stock)]];
    c.innerHTML = `<form class="dova-ext-filtros" data-f><div><label for="sc-d">Desde</label><input id="sc-d" type="date" value="${r.desde}" required/></div><div><label for="sc-h">Hasta</label><input id="sc-h" type="date" value="${r.hasta}" required/></div><button class="dova-btn-secundario">Ver</button></form><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Del ${fmtFecha(r.desde)} al ${fmtFecha(r.hasta)}</th>${r.sedes.map((s) => `<th>${esc(s.nombre)}</th>`).join('')}<th>Toda la clínica</th></tr></thead><tbody>${F.map(([t, v]) => `<tr><td>${t}</td>${r.sedes.map((s) => `<td>${v(s)}</td>`).join('')}<td><strong>${v(r.total)}</strong></td></tr>`).join('')}</tbody></table></div><p class="dova-nota">Un paciente atendido en dos sucursales cuenta en las dos, y una sola vez en el total.</p>`;
    c.querySelector('[data-f]').addEventListener('submit', (e) => { e.preventDefault(); comparar(c, { desde: c.querySelector('#sc-d').value, hasta: c.querySelector('#sc-h').value }).catch((er) => toast(er.message, 'error')); });
  }
  // Caja mirando todas: cómo está cada una y entrar a la que haga falta.
  function cajas(c, e) {
    c.innerHTML = `<p class="dova-nota">Cada sucursal tiene su caja. Entrá a una para abrirla, cobrar o cerrarla.</p><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Sucursal</th><th>Caja</th><th>Efectivo en el cajón</th><th>Otros medios</th><th></th></tr></thead><tbody>${e.cajas.map((k) => `<tr><td><strong>${esc(k.sede)}</strong></td><td>${k.abierta ? `${badge('Abierta', 'ok')} <span class="dova-nota">desde ${X.fmtFechaHora(k.desde)}</span>` : badge('Cerrada', 'info')}</td><td>${k.abierta ? fmtGs(k.efectivo) : '-'}</td><td>${k.abierta ? fmtGs(k.otrosMedios) : '-'}</td><td class="dova-ext-acciones"><button type="button" class="dova-btn-link" data-ent="${k.sedeId}">Entrar</button></td></tr>`).join('')}</tbody></table></div>`;
    c.querySelectorAll('[data-ent]').forEach((b) => b.addEventListener('click', () => cambiar(Number(b.dataset.ent))));
  }
  function seccion(root) {
    root.innerHTML = '<h2 class="dova-view-title">Sucursales</h2><div data-subs></div>';
    X.subPestanas(root.querySelector('[data-subs]'), [{ id: 'lista', texto: 'Sucursales', render: sucursales }, { id: 'profesionales', texto: 'Dónde atiende cada uno', render: profesionales }, { id: 'personas', texto: 'Quién trabaja en cada una', render: personas }, { id: 'comparar', texto: 'Comparar', render: (c) => comparar(c) }]);
  }
  return { iniciar, conAlcance, aviso, nombrar, cambiar, cajas, seccion, puedeAdministrar: () => puede('sedes.manage') };
})();
window.DovaSedes = DovaSedes;
DovaPantallas.registrar('sucursales', { permiso: 'sedes.manage', dibujar: (c) => DovaSedes.seccion(c) });
