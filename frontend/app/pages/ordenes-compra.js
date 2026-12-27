/* Inventario → Qué comprar y Órdenes de compra.
   - comprar(cont): lo que se va a acabar, cuánto pedir y hasta cuándo; se marca y se arma la orden (una por proveedor).
   - ordenes(cont): solicitud → aprobación → recepción (total o parcial, con diferencias) → stock. */
const DovaOrdenes = (() => {
  const X = DovaExt;
  const { esc, fmtFecha, fmtGs, puede, badge, toast } = X;
  const num = (v) => Number(v || 0);
  const ESTADO = { solicitada: ['Por aprobar', 'atencion'], aprobada: ['Aprobada: falta recibir', 'info'], recibida_parcial: ['Recibida en parte', 'atencion'], recibida: ['Recibida', 'ok'], rechazada: ['Rechazada', 'critica'], cancelada: ['Cancelada', 'critica'] };
  const recibe = () => puede('inventario.manage', 'proveedores.manage');
  const n2 = (v) => num(v).toLocaleString('es-PY', { maximumFractionDigits: 2 });

  async function comprar(c, cobertura = 30) {
    const r = await DOVA.get(`/inventario/pronostico?cobertura=${cobertura}`); const pedir = r.items.filter((i) => i.cantidad > 0); const vencen = r.items.filter((i) => i.porVencer > 0 && i.consumoDiario > 0);
    c.innerHTML = `<div class="dova-ext-toolbar"><p class="dova-nota" style="margin:0">Según lo que se usó en los últimos 90 días, los turnos agendados, lo que vence, lo que ya está pedido y lo que tarda en llegar.</p>
        <span class="dova-ext-toolbar-botones"><label for="oc-cob">Comprar para</label> <select id="oc-cob">${[15, 30, 60, 90].map((d) => `<option value="${d}" ${d === cobertura ? 'selected' : ''}>${d} días</option>`).join('')}</select></span></div>
      <h3 class="dova-section-title">Para pedir (${pedir.length})</h3>
      ${pedir.length ? `<form data-oc-form><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th><input type="checkbox" data-todos checked aria-label="Marcar todos"/></th><th>Insumo</th><th>Por qué</th><th>Stock</th><th>Usa por mes</th><th>Ya pedido</th><th>Pedir antes del</th><th>Cantidad</th><th>Proveedor</th></tr></thead><tbody>
        ${pedir.map((i) => `<tr data-ins="${i.insumoId}"><td><input type="checkbox" data-si checked aria-label="Pedir ${esc(i.insumo)}"/></td><td>${esc(i.insumo)}${i.urgente ? ` ${badge('Urgente', 'critica')}` : ''}</td><td class="dova-nota">${esc(i.motivo || '')}</td><td>${n2(i.stock)}</td><td>${i.consumoMes ? n2(i.consumoMes) : '-'}</td><td>${i.pedido ? n2(i.pedido) : '-'}</td><td>${i.pedirAntesDe ? fmtFecha(i.pedirAntesDe) : '-'}</td><td><input type="number" min="0.01" step="0.01" value="${i.cantidad}" data-cant style="width:90px" aria-label="Cantidad de ${esc(i.insumo)}"/></td><td>${esc(i.proveedor || 'Sin proveedor')}</td></tr>`).join('')}</tbody></table></div>
        <p class="dova-error-text" data-error hidden></p><p><button type="submit" class="dova-btn-primary">Armar el pedido</button> <span class="dova-nota">Se crea una orden por proveedor${puede('compras.aprobar') ? '' : ', para que la apruebe el administrador'}.</span></p></form>` : '<p class="dova-vacio">No hace falta comprar nada por ahora.</p>'}
      ${vencen.length ? `<h3 class="dova-section-title">Va a vencer sin llegar a usarse</h3><div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Insumo</th><th>Sobraría</th><th>Usa por mes</th></tr></thead><tbody>${vencen.map((i) => `<tr><td>${esc(i.insumo)}</td><td>${n2(i.porVencer)}</td><td>${n2(i.consumoMes)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
    c.querySelector('#oc-cob').addEventListener('change', (e) => comprar(c, Number(e.target.value)));
    const f = c.querySelector('[data-oc-form]'); if (!f) return;
    f.querySelector('[data-todos]').addEventListener('change', (e) => f.querySelectorAll('[data-si]').forEach((x) => { x.checked = e.target.checked; }));
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const err = f.querySelector('[data-error]'); err.hidden = true; const grupos = new Map();
      f.querySelectorAll('[data-ins]').forEach((tr) => { if (!tr.querySelector('[data-si]').checked) return; const i = pedir.find((x) => String(x.insumoId) === tr.dataset.ins); const k = i.proveedorId || 0; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push({ insumoId: i.insumoId, cantidad: Number(tr.querySelector('[data-cant]').value), precio: i.precio || 0 }); });
      if (!grupos.size) { err.textContent = 'Marcá al menos un insumo'; err.hidden = false; return; }
      const b = f.querySelector('[type=submit]'); b.disabled = true;
      try { for (const [prov, items] of grupos) await DOVA.post('/inventario/ordenes', { proveedorId: prov || undefined, items, nota: `Sugerido por DOVA para ${cobertura} días` }); toast(grupos.size === 1 ? 'Orden de compra creada' : `${grupos.size} órdenes de compra creadas`, 'ok'); comprar(c, cobertura); } catch (ex) { err.textContent = ex.message; err.hidden = false; b.disabled = false; }
    });
  }

  async function ordenes(c, todas = false) {
    const l = await DOVA.get(`/inventario/ordenes${todas ? '' : '?abiertas=1'}`); const recargar = () => ordenes(c, todas);
    c.innerHTML = `<div class="dova-ext-toolbar"><label class="dova-check"><input type="checkbox" data-todas ${todas ? 'checked' : ''}/> Ver también las terminadas</label><span class="dova-ext-toolbar-botones"><button type="button" class="dova-btn-primary" data-nueva>+ Pedir insumos</button></span></div>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>N.º</th><th>Pedida</th><th>Proveedor</th><th>Insumos</th><th>Total estimado</th><th>Llega</th><th>Estado</th><th></th></tr></thead><tbody>
      ${l.map((o) => `<tr><td>${o.numero}</td><td>${fmtFecha(o.solicitadaEn)}<div class="dova-nota">${esc(o.solicitadaPor || '')}</div></td><td>${esc(o.proveedor || 'Sin elegir')}</td><td>${o.cantidad}</td><td>${fmtGs(o.total)}</td><td>${o.entregaPrevista ? `${fmtFecha(o.entregaPrevista)}${['aprobada', 'recibida_parcial'].includes(o.estado) && o.entregaPrevista < X.hoy() ? ` ${badge('Atrasada', 'critica')}` : ''}` : '-'}</td><td>${badge(...ESTADO[o.estado])}</td><td><button type="button" class="dova-btn-link" data-ver="${o.id}">Ver</button></td></tr>`).join('') || `<tr><td colspan="8" class="dova-vacio">${todas ? 'Todavía no hay órdenes de compra.' : 'No hay órdenes pendientes.'}</td></tr>`}</tbody></table></div>`;
    c.querySelector('[data-todas]').addEventListener('change', (e) => ordenes(c, e.target.checked)); c.querySelector('[data-nueva]').addEventListener('click', () => formulario(null, recargar));
    c.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => detalle(Number(b.dataset.ver), recargar)));
  }

  async function formulario(o, alGuardar) {
    const [ins, provs] = await Promise.all([DOVA.get('/inventario/insumos'), DOVA.get('/inventario/proveedores')]); const act = ins.filter((i) => i.activo !== false);
    const fila = (x = {}) => `<tr data-fila><td><select data-i aria-label="Insumo" required><option value="">Elegí un insumo…</option>${act.map((i) => `<option value="${i.id}" data-p="${num(i.precio_compra)}" ${i.id === x.insumoId ? 'selected' : ''}>${esc(i.nombre)}</option>`).join('')}</select></td><td><input data-c type="number" min="0.01" step="0.01" value="${x.cantidad || 1}" style="width:90px" aria-label="Cantidad"/></td><td><input data-pr data-monto type="number" min="0" step="1" value="${num(x.precio)}" style="width:120px" aria-label="Precio estimado"/></td><td><button type="button" class="dova-btn-link dova-ext-peligro" data-q>Quitar</button></td></tr>`;
    const box = X.modal(o ? `Modificar la orden N.º ${o.numero}` : 'Pedir insumos', `<form class="dova-ext-modal-form"><div class="dova-ext-form-grid"><div class="dova-ext-campo"><label for="oc-prov">Proveedor</label><select id="oc-prov"><option value="">Lo elige quien aprueba</option>${provs.map((p) => `<option value="${p.id}" ${o && o.proveedorId === p.id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></div><div class="dova-ext-campo"><label for="oc-nota">Nota</label><input id="oc-nota" maxlength="500" value="${esc((o && o.nota) || '')}"/></div></div>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla dova-op-items"><thead><tr><th>Insumo</th><th>Cantidad</th><th>Precio unit. estimado</th><th></th></tr></thead><tbody data-filas>${o ? o.items.map(fila).join('') : fila()}</tbody></table></div><button type="button" class="dova-btn-secundario" data-mas>+ Agregar insumo</button>
      <p class="dova-error-text" data-error hidden></p><div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">${o ? 'Guardar' : 'Pedir'}</button></div></form>`, { ancho: 'ancho' });
    const f = box.querySelector('form'); const tb = f.querySelector('[data-filas]');
    f.querySelector('[data-mas]').addEventListener('click', () => tb.insertAdjacentHTML('beforeend', fila())); tb.addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) b.closest('tr').remove(); });
    tb.addEventListener('change', (e) => { if (e.target.matches('[data-i]') && e.target.value) e.target.closest('tr').querySelector('[data-pr]').value = e.target.selectedOptions[0].dataset.p; });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const err = f.querySelector('[data-error]'); err.hidden = true;
      const cuerpo = { proveedorId: f.querySelector('#oc-prov').value || undefined, nota: f.querySelector('#oc-nota').value, items: [...tb.querySelectorAll('[data-fila]')].map((t) => ({ insumoId: Number(t.querySelector('[data-i]').value), cantidad: Number(t.querySelector('[data-c]').value), precio: Number(t.querySelector('[data-pr]').value || 0) })) };
      try { if (o) await DOVA.put(`/inventario/ordenes/${o.id}`, cuerpo); else await DOVA.post('/inventario/ordenes', cuerpo); X.cerrarModal(); toast(o ? 'Orden modificada' : 'Pedido enviado', 'ok'); alGuardar(); } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }

  async function detalle(id, recargar) {
    let o; try { o = await DOVA.get(`/inventario/ordenes/${id}`); } catch (e) { toast(e.message, 'error'); return; }
    const aprueba = puede('compras.aprobar'); const tel = o.proveedorWhatsapp || o.proveedorTelefono; const pend = ['aprobada', 'recibida_parcial'].includes(o.estado);
    const box = X.modal(`Orden de compra N.º ${o.numero}`, `<p>${badge(...ESTADO[o.estado])} <strong>${esc(o.proveedor || 'Sin proveedor')}</strong> · pedida por ${esc(o.solicitadaPor || '-')} el ${fmtFecha(o.solicitadaEn)}${o.resueltaPor ? ` · ${o.estado === 'rechazada' ? 'rechazada' : 'aprobada'} por ${esc(o.resueltaPor)}` : ''}</p>${o.nota ? `<p class="dova-nota">${esc(o.nota)}</p>` : ''}${o.motivo ? `<p class="dova-nota dova-nota-alerta">${esc(o.motivo)}</p>` : ''}
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Insumo</th><th>Pedido</th><th>Recibido</th><th>Precio estimado</th><th>Última compra</th><th>Hay</th></tr></thead><tbody>${o.items.map((i) => `<tr><td>${esc(i.insumo)}</td><td>${n2(i.cantidad)}</td><td>${n2(i.recibido)}${o.estado === 'recibida' && i.recibido < i.cantidad ? ` ${badge(`Faltaron ${n2(i.cantidad - i.recibido)}`, 'atencion')}` : ''}</td><td>${fmtGs(i.precio)}</td><td>${i.precioAnterior ? fmtGs(i.precioAnterior) : '-'}</td><td>${n2(i.stock)}</td></tr>`).join('')}</tbody></table></div><p class="dova-op-total">Total estimado: <strong>${fmtGs(o.total)}</strong></p>
      ${o.recepciones.length ? `<h3 class="dova-section-title">Recepciones</h3>${o.recepciones.map((r) => `<p><strong>${esc(X.fmtFechaHora(r.fecha))}</strong> · ${esc(r.usuario || '')}${r.nota ? ` · ${esc(r.nota)}` : ''}</p><ul class="dova-oc-rec">${r.items.map((i) => `<li>${esc(i.insumo)}: ${n2(i.recibido)}${i.lote ? `, lote ${esc(i.lote)}` : ''}${i.vencimiento ? `, vence ${fmtFecha(i.vencimiento)}` : ''}${i.precio !== i.precioPedido ? ` · precio ${fmtGs(i.precio)} (se pidió a ${fmtGs(i.precioPedido)})` : ''}${i.rechazado ? ` · ${n2(i.rechazado)} con problemas: ${esc(i.motivo)}` : ''}</li>`).join('')}</ul>`).join('')}` : ''}
      ${o.estado === 'solicitada' && aprueba ? '<div class="dova-ext-campo" style="max-width:260px"><label for="oc-entrega">Entrega prevista (opcional)</label><input id="oc-entrega" type="date"/></div>' : ''}
      <p class="dova-error-text" data-error hidden></p><div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button>
        ${o.estado === 'solicitada' && (aprueba || recibe()) ? '<button type="button" class="dova-btn-secundario" data-editar>Modificar</button>' : ''}${o.estado === 'solicitada' && aprueba ? '<button type="button" class="dova-btn-secundario dova-ext-peligro" data-ac="rechazar">Rechazar</button><button type="button" class="dova-btn-primary" data-ac="aprobar">Aprobar</button>' : ''}
        ${pend && tel ? '<button type="button" class="dova-btn-secundario" data-wa>Mandar al proveedor</button>' : ''}${pend && aprueba ? `<button type="button" class="dova-btn-secundario dova-ext-peligro" data-ac="${o.estado === 'aprobada' ? 'cancelar' : 'cerrar'}">${o.estado === 'aprobada' ? 'Cancelar orden' : 'Cerrar con faltantes'}</button>` : ''}${pend && recibe() ? '<button type="button" class="dova-btn-primary" data-recibir>Recibir</button>' : ''}</div>`, { ancho: 'ancho' });
    const err = box.querySelector('[data-error]'); const en = (s, fn) => { const b = box.querySelector(s); if (b) b.addEventListener('click', fn); };
    en('[data-editar]', () => formulario(o, recargar)); en('[data-recibir]', () => recibir(o, recargar));
    en('[data-wa]', () => { const n = DovaAyudantes.telWhatsapp(tel); if (!n) { DovaAyudantes.toast('El teléfono del proveedor no es válido', 'error'); return; } window.open(`https://wa.me/${n}?text=${encodeURIComponent(`Hola, somos ${(DOVA.clinicaActual() || {}).nombre || 'la clínica'}. Queremos hacer este pedido (orden N.º ${o.numero}):\n${o.items.filter((i) => i.recibido < i.cantidad).map((i) => `- ${i.insumo}: ${n2(i.cantidad - i.recibido)}`).join('\n')}\n¿Nos confirman precio y fecha de entrega?`)}`, '_blank', 'noopener'); });
    box.querySelectorAll('[data-ac]').forEach((b) => b.addEventListener('click', async () => {
      const mandar = async (extra) => { await DOVA.post(`/inventario/ordenes/${o.id}/resolver`, { accion: b.dataset.ac, ...extra }); X.cerrarModal(); toast('Orden actualizada', 'ok'); recargar(); };
      if (b.dataset.ac !== 'aprobar') { X.modalForm(b.textContent, [{ k: 'motivo', label: 'Motivo', req: true, max: 300, ancho: 'completo' }], {}, mandar, { textoBoton: b.textContent }); return; }
      err.hidden = true; try { await mandar({ entregaPrevista: box.querySelector('#oc-entrega').value || undefined }); } catch (e) { err.textContent = e.message; err.hidden = false; }
    }));
  }

  function recibir(o, recargar) {
    const faltan = o.items.filter((i) => i.recibido < i.cantidad);
    const box = X.modal(`Recibir la orden N.º ${o.numero}`, `<form class="dova-ext-modal-form"><p class="dova-nota">Poné lo que llegó bien: entra al stock. Si algo vino mal, anotalo en «Con problemas» (no entra).</p>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla dova-op-items"><thead><tr><th>Insumo</th><th>Falta</th><th>Llegó</th><th>Precio</th><th>Lote</th><th>Vence</th><th>Con problemas</th></tr></thead><tbody>${faltan.map((i) => `<tr data-it="${i.id}"><td>${esc(i.insumo)}</td><td>${n2(i.cantidad - i.recibido)}</td><td><input data-r type="number" min="0" step="0.01" max="${i.cantidad - i.recibido}" value="${i.cantidad - i.recibido}" style="width:80px" aria-label="Llegó"/></td><td><input data-p data-monto type="number" min="0" value="${i.precio}" style="width:110px" aria-label="Precio"/></td><td><input data-l maxlength="60" style="width:90px" aria-label="Lote"/></td><td><input data-v type="date" aria-label="Vencimiento"/></td><td><input data-m type="number" min="0" step="0.01" value="0" style="width:70px" aria-label="Con problemas"/><input data-q maxlength="200" placeholder="Qué pasó" style="margin-top:4px" aria-label="Qué pasó"/></td></tr>`).join('')}</tbody></table></div>
      <div class="dova-ext-campo"><label for="oc-rn">Nota (remito, factura…)</label><input id="oc-rn" maxlength="500"/></div><label class="dova-check"><input type="checkbox" data-cerrar/> Lo que falta ya no va a llegar: cerrar la orden</label>
      <p class="dova-error-text" data-error hidden></p><div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Cargar al stock</button></div></form>`, { ancho: 'ancho' });
    const f = box.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const err = f.querySelector('[data-error]'); err.hidden = true; const b = f.querySelector('[type=submit]'); b.disabled = true; const v = (t, s) => t.querySelector(s).value;
      try { const r = await DOVA.post(`/inventario/ordenes/${o.id}/recibir`, { nota: f.querySelector('#oc-rn').value, cerrar: f.querySelector('[data-cerrar]').checked, items: [...f.querySelectorAll('[data-it]')].map((t) => ({ itemId: Number(t.dataset.it), recibido: Number(v(t, '[data-r]') || 0), precio: Number(v(t, '[data-p]') || 0), lote: v(t, '[data-l]') || undefined, vencimiento: v(t, '[data-v]') || undefined, rechazado: Number(v(t, '[data-m]') || 0), motivo: v(t, '[data-q]') || undefined })) }); X.cerrarModal(); toast(r.estado === 'recibida' ? 'Recibido: el stock está actualizado' : 'Recibido en parte: la orden sigue abierta', 'ok'); recargar(); } catch (ex) { err.textContent = ex.message; err.hidden = false; b.disabled = false; }
    });
  }
  return { comprar, ordenes };
})();
window.DovaOrdenes = DovaOrdenes;
