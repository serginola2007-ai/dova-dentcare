/* Finanzas → Conciliación bancaria: se carga el extracto del banco y se compara con los cobros y las compras.
   DOVA sugiere; cada coincidencia la confirma una persona. */
const DovaConciliacion = (() => {
  const X = DovaExt;
  const { esc, fmtFecha, fmtGs, puede, badge, toast } = X;
  const importe = (n) => `<span class="${n < 0 ? 'dova-nota' : ''}">${n < 0 ? '− ' : ''}${fmtGs(Math.abs(n))}</span>`;
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const LISTAS = { pendiente: 'Por resolver', conciliado: 'Conciliados', aparte: 'Otros movimientos', sinbanco: 'Cobros que no están en el banco', extractos: 'Extractos cargados' };

  // ---------- Cargar el extracto: revisar y guardar
  function cargarExtracto(cuentas, alGuardar) {
    const box = X.modal('Cargar extracto del banco', `<form class="dova-ext-modal-form"><div class="dova-ext-form-grid">
      <div class="dova-ext-campo dova-ext-campo-completo"><label for="cb-cuenta">Cuenta *</label><input id="cb-cuenta" name="cuenta" list="cb-cuentas" required minlength="2" maxlength="80" placeholder="Ej.: Ueno, cuenta corriente" value="${esc(cuentas[0] || '')}"/><datalist id="cb-cuentas">${cuentas.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist><p class="dova-ext-ayuda">Alcanza con un nombre que la distinga. No hace falta el número completo.</p></div>
      <div class="dova-ext-campo dova-ext-campo-completo"><label for="cb-archivo">Archivo del banco *</label><input id="cb-archivo" type="file" name="archivo" accept=".csv,.xlsx" required/><p class="dova-ext-ayuda">Excel (.xlsx) o CSV, tal como lo descarga el banco. Necesita la fecha y el importe (o crédito y débito).</p></div></div>
      <div data-cb-revision></div><p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Revisar</button></div></form>`);
    const f = box.querySelector('form'); const out = f.querySelector('[data-cb-revision]'); const err = f.querySelector('[data-error]'); const b = f.querySelector('[type=submit]'); let revisado = false;
    const reiniciar = () => { revisado = false; out.innerHTML = ''; err.hidden = true; b.textContent = 'Revisar'; b.disabled = false; };
    f.archivo.addEventListener('change', reiniciar); f.cuenta.addEventListener('input', reiniciar);
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true; const a = f.archivo.files[0]; if (!a) return; b.disabled = true;
      const fd = new FormData(); fd.append('modo', revisado ? 'guardar' : 'revisar'); fd.append('cuenta', f.cuenta.value.trim()); fd.append('archivo', a);
      try {
        const r = await DOVA.postForm('/conciliacion/extractos', fd);
        if (r.modo === 'guardar') { X.cerrarModal(); toast(`${plural(r.nuevos, 'movimiento cargado', 'movimientos cargados')}`, 'ok'); alGuardar(); return; }
        out.innerHTML = `<div class="dova-imp-cifras"><div><strong>${r.leidos}</strong><span>movimientos del ${fmtFecha(r.desde)} al ${fmtFecha(r.hasta)}</span></div><div><strong>${r.nuevos}</strong><span>nuevos</span></div><div><strong>${r.repetidos}</strong><span>ya estaban cargados</span></div><div class="${r.cantidadErrores ? 'dova-imp-mal' : ''}"><strong>${r.cantidadErrores}</strong><span>no se pudieron leer</span></div></div>
          <p>Entradas ${fmtGs(r.entradas)} · salidas ${fmtGs(r.salidas)}</p>
          ${r.errores.length ? `<details open><summary>Renglones que no se cargan</summary><ul class="dova-imp-lista">${r.errores.map((x) => `<li>Fila ${x.fila}: ${esc(x.mensaje)}</li>`).join('')}</ul></details>` : ''}
          ${r.muestra.length ? `<div class="dova-imp-tabla"><table class="dova-tabla"><thead><tr><th>Fecha</th><th>Detalle del banco</th><th>Importe</th></tr></thead><tbody>${r.muestra.map((m) => `<tr><td>${fmtFecha(m.fecha)}</td><td>${esc(m.descripcion || '-')}</td><td>${importe(m.importe)}</td></tr>`).join('')}</tbody></table></div><p class="dova-nota">Se muestran los primeros ${r.muestra.length}. Comprobá que las fechas y los importes coincidan con el banco.</p>` : ''}`;
        if (r.nuevos) { revisado = true; b.textContent = `Cargar ${plural(r.nuevos, 'movimiento', 'movimientos')}`; } else { err.textContent = 'Todos los movimientos de este extracto ya estaban cargados.'; err.hidden = false; }
      } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { b.disabled = false; }
    });
  }

  // ---------- Acciones sobre un movimiento
  const titulo = (m) => `${fmtFecha(m.fecha)} · ${m.importe < 0 ? '− ' : ''}${fmtGs(Math.abs(m.importe))}`;
  const textoBanco = (m) => `<p class="dova-nota">Banco: ${esc(m.descripcion || 'sin detalle')}${m.referencia ? ` · ${esc(m.referencia)}` : ''}</p>`;
  async function conciliar(m, tipo, ids, nota) { await DOVA.post(`/conciliacion/movimientos/${m.id}/conciliar`, { tipo, ids, nota: nota || undefined }); toast('Movimiento conciliado', 'ok'); }

  function buscar(m, recargar) {
    const entra = m.importe > 0; const total = Math.abs(m.importe); const elegidos = new Map();
    const box = X.modal(`Buscar ${entra ? 'el cobro' : 'la compra'}: ${titulo(m)}`, `<form class="dova-ext-modal-form">${textoBanco(m)}
      <div class="dova-ext-campo"><label for="cb-texto">${entra ? 'Paciente (nombre o C.I.)' : 'Proveedor'}</label><input id="cb-texto" type="search" autocomplete="off"/></div>
      <p class="dova-nota">${entra ? 'Podés elegir varios: por ejemplo, los cobros con tarjeta que el banco acreditó juntos.' : 'Podés elegir varias compras pagadas juntas.'}</p>
      <div data-res class="dova-imp-tabla"></div><p data-suma aria-live="polite"></p>
      <div class="dova-ext-campo" data-nota hidden><label for="cb-nota">Por qué no suma lo mismo *</label><input id="cb-nota" maxlength="200" placeholder="Ej.: comisión de la tarjeta"/></div>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary" disabled>Conciliar</button></div></form>`, { ancho: 'ancho' });
    const f = box.querySelector('form'); const res = f.querySelector('[data-res]'); const b = f.querySelector('[type=submit]'); const err = f.querySelector('[data-error]'); let items = []; let turno = 0;
    const suma = () => { const s = [...elegidos.values()].reduce((a, x) => a + x.monto, 0); const dif = Math.round((total - s) * 100) / 100; b.disabled = !elegidos.size; f.querySelector('[data-nota]').hidden = !elegidos.size || !dif; f.querySelector('[data-suma]').innerHTML = elegidos.size ? `Elegido: <strong>${fmtGs(s)}</strong>${dif ? ` · diferencia de ${fmtGs(Math.abs(dif))}` : ' · suma exacto'}` : ''; return dif; };
    const traer = async () => {
      const yo = ++turno; const r = await DOVA.get(`/conciliacion/movimientos/${m.id}/buscar?texto=${encodeURIComponent(f.querySelector('#cb-texto').value)}`); if (yo !== turno) return; items = r.items;
      res.innerHTML = items.length ? `<table class="dova-tabla"><thead><tr><th></th><th>Fecha</th><th>${entra ? 'Paciente' : 'Proveedor'}</th><th>Monto</th></tr></thead><tbody>${items.map((x) => `<tr><td><input type="checkbox" value="${x.id}" id="cb-i-${x.id}" aria-label="${esc(x.quien)}, ${fmtGs(x.monto)}" ${elegidos.has(x.id) ? 'checked' : ''}/></td><td>${fmtFecha(x.fecha)}</td><td><label for="cb-i-${x.id}">${esc(x.quien)}</label>${x.detalle ? `<div class="dova-nota">${esc(x.detalle)}</div>` : ''}</td><td>${fmtGs(x.monto)}</td></tr>`).join('')}</tbody></table>${r.total > items.length ? `<p class="dova-nota">Se muestran ${items.length} de ${r.total}. Escribí un nombre para achicar la lista.</p>` : ''}`
        : `<p class="dova-vacio">No hay ${entra ? 'cobros' : 'compras'} sin conciliar cerca de esa fecha.</p>`;
    };
    const mostrarError = (ex) => { err.textContent = ex.message; err.hidden = false; };
    let espera; f.querySelector('#cb-texto').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(() => traer().catch(mostrarError), 250); });
    res.addEventListener('change', (e) => { const x = items.find((i) => String(i.id) === e.target.value); if (!x) return; if (e.target.checked) elegidos.set(x.id, x); else elegidos.delete(x.id); suma(); });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true; const nota = f.querySelector('#cb-nota').value.trim(); if (suma() && !nota) { mostrarError(new Error('Escribí por qué no suma lo mismo')); return; } b.disabled = true;
      try { await conciliar(m, entra ? 'cobro' : 'compra', [...elegidos.keys()], nota); X.cerrarModal(); recargar(); } catch (ex) { mostrarError(ex); b.disabled = false; }
    });
    traer().catch(mostrarError);
  }

  async function cargarCobro(m, recargar) {
    const mets = (await DovaTurnos.opcionesMetodos()).filter(([k]) => k !== 'efectivo');
    const box = X.modal(`Cargar el cobro: ${titulo(m)}`, `<form class="dova-ext-modal-form">${textoBanco(m)}<div class="dova-ext-form-grid">${DovaTurnos.campoPacienteHtml('pacienteId')}
      <div class="dova-ext-campo"><label for="cb-metodo">Medio de pago *</label><select id="cb-metodo">${mets.map(([k, t]) => `<option value="${esc(k)}" ${k === 'transferencia' ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="dova-ext-campo"><label for="cb-cuota">Aplicar a una cuota</label><select id="cb-cuota" disabled><option value="">Elegí primero el paciente</option></select></div>
      <div class="dova-ext-campo dova-ext-campo-completo"><label for="cb-concepto">Concepto</label><input id="cb-concepto" maxlength="150" value="${esc(`Transferencia del ${fmtFecha(m.fecha)}`)}"/></div></div>
      <p class="dova-nota">Se registra un cobro de ${fmtGs(m.importe)} con fecha de hoy y queda conciliado con este movimiento.</p><p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Registrar cobro</button></div></form>`);
    const f = box.querySelector('form'); const sel = f.querySelector('#cb-cuota'); const err = f.querySelector('[data-error]'); const b = f.querySelector('[type=submit]'); let pid = null; let esOtro = false;
    DovaTurnos.activarBuscadorPaciente(f, async (id) => {
      pid = id; esOtro = false; b.textContent = 'Registrar cobro'; err.hidden = true; sel.disabled = true; if (!id) return;
      const planes = await DOVA.get(`/planes-pago/paciente/${id}`).catch(() => []); if (pid !== id) return;
      const det = await Promise.all(planes.filter((p) => p.estado === 'activo').map((p) => DOVA.get(`/planes-pago/${p.id}`).catch(() => null))); if (pid !== id) return;
      const cuotas = det.filter(Boolean).flatMap((p) => (p.cuotas || []).filter((q) => q.estado === 'pendiente' && Number(q.monto) <= m.importe));
      sel.innerHTML = `<option value="">${cuotas.length ? 'No, a cuenta' : 'No tiene cuotas que cubra este importe'}</option>${cuotas.map((q) => `<option value="${q.id}">Cuota ${q.numero} · ${fmtGs(q.monto)} · vence ${fmtFecha(q.vencimiento)}</option>`).join('')}`; sel.disabled = !cuotas.length;
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true; if (!pid) { err.textContent = 'Elegí el paciente'; err.hidden = false; return; } b.disabled = true;
      try { await DOVA.post(`/conciliacion/movimientos/${m.id}/cobrar`, { pacienteId: Number(pid), metodo: f.querySelector('#cb-metodo').value, cuotaId: sel.value ? Number(sel.value) : undefined, concepto: f.querySelector('#cb-concepto').value.trim() || undefined, esOtro }); X.cerrarModal(); toast('Cobro registrado y conciliado', 'ok'); recargar(); } catch (ex) { err.textContent = ex.message; err.hidden = false; if (ex.codigo === 'YA_COBRADO') { esOtro = true; b.textContent = 'Es otro cobro: registrar'; } } finally { b.disabled = false; }
    });
  }
  const aparte = (m, recargar) => X.modalForm(`Es otra cosa: ${titulo(m)}`, [{ k: 'nota', label: 'Qué es', req: true, max: 200, ancho: 'completo', ayuda: 'Por ejemplo: comisión del banco, pago de alquiler, traspaso entre cuentas propias.' }], {}, async (d) => { await DOVA.post(`/conciliacion/movimientos/${m.id}/aparte`, d); toast('Guardado en otros movimientos', 'ok'); recargar(); });

  // ---------- Listas
  const colBanco = (m) => `<td>${fmtFecha(m.fecha)}</td><td>${esc(m.descripcion || '-')}${m.referencia || m.cuenta ? `<div class="dova-nota">${esc([m.referencia, m.cuenta].filter(Boolean).join(' · '))}</div>` : ''}</td><td>${importe(m.importe)}</td>`;
  function filaPendiente(m) {
    const [a] = m.candidatos; const uno = (x) => `${x.quien} · ${fmtFecha(x.fecha)}`;
    const corresponde = m.segura ? `${badge('Coincide', 'ok')} ${esc(uno(a))}` : m.candidatos.length === 1 ? `${badge('Para revisar', 'atencion')} ${esc(uno(a))}<div class="dova-nota">Mismo importe, pero el banco no lo nombra.</div>`
      : m.candidatos.length ? `<select aria-label="Elegí cuál es" data-cb-cual="${m.id}"><option value="">Elegí cuál es (${m.candidatos.length})</option>${m.candidatos.map((x) => `<option value="${x.id}">${esc(uno(x))}</option>`).join('')}</select>` : `<span class="dova-nota">${m.importe > 0 ? 'No hay un cobro igual en DOVA' : 'No hay una compra igual en DOVA'}</span>`;
    return `<tr data-cb-mov="${m.id}">${colBanco(m)}<td>${corresponde}</td><td class="dova-ext-acciones">${m.candidatos.length ? `<button type="button" class="dova-btn-link" data-cb-conciliar="${m.id}">Conciliar</button>` : ''}<button type="button" class="dova-btn-link" data-cb-buscar="${m.id}">Buscar</button>${m.importe > 0 && puede('pagos.create') ? `<button type="button" class="dova-btn-link" data-cb-cobrar="${m.id}">Cargar cobro</button>` : ''}<button type="button" class="dova-btn-link" data-cb-aparte="${m.id}">Es otra cosa</button></td></tr>`;
  }
  const filaResuelta = (m) => `<tr data-cb-mov="${m.id}">${colBanco(m)}<td>${(m.vinculos || []).map((v) => `${v.pacienteId ? DovaSeccionBase.linkPac(v.pacienteId, v.quien, '') : esc(v.quien)}${m.vinculos.length > 1 ? ` <span class="dova-nota">${fmtGs(v.monto)}</span>` : ''}${v.anulado ? ` ${badge('El cobro se anuló', 'critica')}` : ''}`).join('<br>')}${m.nota ? `<div class="dova-nota">${esc(m.nota)}</div>` : ''}</td><td>${esc(m.resueltoPor || '-')}</td><td class="dova-ext-acciones"><button type="button" class="dova-btn-link" data-cb-deshacer="${m.id}">Deshacer</button></td></tr>`;
  const tabla = (cab, filas, vacio) => `<div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr>${cab.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody data-cuerpo>${filas || `<tr><td colspan="${cab.length}" class="dova-vacio">${vacio}</td></tr>`}</tbody></table></div>`;

  async function seccion(c, ver = 'pendiente') {
    const [t, l] = await Promise.all([DOVA.get('/conciliacion/resumen'), LISTAS[ver] && !['sinbanco', 'extractos'].includes(ver) ? DOVA.get(`/conciliacion?estado=${ver}`) : { items: [], seguras: 0 }]);
    const recargar = () => seccion(c, ver); const cuentas = [...new Set(t.extractos.map((e) => e.cuenta))]; const items = l.items;
    const cuerpo = !t.extractos.length ? '<div class="dova-vacio"><p><strong>Todavía no cargaste ningún extracto.</strong></p><p>Descargá los movimientos desde la página del banco, en Excel o CSV, y cargalos acá. DOVA te muestra a qué cobro corresponde cada uno y vos confirmás.</p></div>'
      : ver === 'pendiente' ? tabla(['Fecha', 'Detalle del banco', 'Importe', 'Corresponde a', ''], '', 'No queda nada por resolver.')
        : ver === 'conciliado' ? tabla(['Fecha', 'Detalle del banco', 'Importe', 'Conciliado con', 'Quién', ''], '', 'Todavía no hay movimientos conciliados.')
          : ver === 'aparte' ? tabla(['Fecha', 'Detalle del banco', 'Importe', 'Qué es', 'Quién', ''], '', 'No hay otros movimientos.')
            : ver === 'sinbanco' ? `<p class="dova-nota">Cobros que no son en efectivo, de los días que cubren los extractos, y que no aparecen en el banco. Puede que se hayan cargado mal o que todavía no se acreditaran.</p>${tabla(['Fecha', 'Paciente', 'Concepto', 'Medio', 'Monto'], t.sinBanco.slice(0, 500).map((x) => `<tr><td>${fmtFecha(x.fecha)}</td><td>${DovaSeccionBase.linkPac(x.pacienteId, x.paciente, '')}</td><td>${esc(x.concepto || '-')}</td><td>${esc(X.etiqueta ? X.etiqueta(x.metodo) : x.metodo)}</td><td>${fmtGs(x.monto)}</td></tr>`).join(''), 'Todos los cobros de esos días están en el banco.')}`
              : tabla(['Cuenta', 'Período', 'Movimientos', 'Por resolver', 'Cargado', ''], t.extractos.map((e) => `<tr><td>${esc(e.cuenta)}${e.archivo ? `<div class="dova-nota">${esc(e.archivo)}</div>` : ''}</td><td>${fmtFecha(e.desde)} al ${fmtFecha(e.hasta)}</td><td>${e.movimientos}</td><td>${e.pendientes}</td><td>${fmtFecha(e.creadoEn)}${e.creadoPor ? `<div class="dova-nota">${esc(e.creadoPor)}</div>` : ''}</td><td class="dova-ext-acciones">${e.pendientes === e.movimientos ? `<button type="button" class="dova-btn-link dova-ext-peligro" data-cb-quitar="${e.id}">Quitar</button>` : ''}</td></tr>`).join(''), '');
    c.innerHTML = `<div class="dova-ext-kpis">${DovaSeccionBase.kpi(t.pendientes, 'Movimientos por resolver', { alerta: t.pendientes > 0 })}${DovaSeccionBase.kpi(fmtGs(t.entradasPendientes), 'Entró al banco y falta identificar')}${DovaSeccionBase.kpi(t.sinBanco.length, 'Cobros que no están en el banco', { alerta: t.sinBanco.length > 0 })}</div>
      ${t.conAnulado ? `<p class="dova-nota"><strong>${plural(t.conAnulado, 'movimiento conciliado tiene', 'movimientos conciliados tienen')} un cobro que después se anuló.</strong> Revisalos en «Conciliados».</p>` : ''}
      <div class="dova-ext-toolbar"><div><label for="cb-ver">Ver</label> <select id="cb-ver">${Object.entries(LISTAS).map(([k, v]) => `<option value="${k}" ${k === ver ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <span class="dova-ext-toolbar-botones">${l.seguras ? `<button type="button" class="dova-btn-secundario" data-cb-seguras>${l.seguras === 1 ? 'Conciliar la que coincide' : `Conciliar las ${l.seguras} que coinciden`}</button>` : ''}<button type="button" class="dova-btn-primary" data-cb-cargar>Cargar extracto</button></span></div>${cuerpo}`;
    const cu = c.querySelector('[data-cuerpo]'); if (cu && items.length) { cu.innerHTML = ''; X.filasPorPartes(cu, items, ver === 'pendiente' ? filaPendiente : filaResuelta, { columnas: ver === 'pendiente' ? 5 : 6 }); }
    c.querySelector('#cb-ver').addEventListener('change', (e) => seccion(c, e.target.value));
    c.querySelector('[data-cb-cargar]').addEventListener('click', () => cargarExtracto(cuentas, () => seccion(c, 'pendiente')));
    const seg = c.querySelector('[data-cb-seguras]');
    if (seg) seg.addEventListener('click', async () => {
      const s = items.filter((m) => m.segura); if (!(await DovaTurnos.confirmar(`Conciliar ${plural(s.length, 'movimiento', 'movimientos')}`, `En ${s.length === 1 ? 'este' : 'todos'} coincide el importe, la fecha es cercana y el banco nombra al ${s.some((m) => m.importe < 0) ? 'paciente o proveedor' : 'paciente'}.</p><ul class="dova-imp-lista">${s.slice(0, 100).map((m) => `<li>${fmtFecha(m.fecha)} · ${fmtGs(Math.abs(m.importe))} · ${esc(m.candidatos[0].quien)}</li>`).join('')}</ul><p>${s.length > 100 ? `Y ${s.length - 100} más.` : ''}`, 'Conciliar'))) return;
      try { const r = await DOVA.post('/conciliacion/seguras', { pares: s.map((m) => ({ movimientoId: m.id, tipo: m.candidatos[0].tipo, id: m.candidatos[0].id })) }); toast(`${plural(r.conciliados, 'conciliado', 'conciliados')}${r.omitidos ? ` · ${r.omitidos} cambiaron y quedaron para revisar` : ''}`, 'ok'); recargar(); } catch (ex) { toast(ex.message, 'error'); }
    });
    // Un solo oyente para toda la lista (puede tener miles de filas). Se guarda en la tabla, que se rehace en cada carga.
    const tb = c.querySelector('.dova-ext-tabla-wrap');
    if (tb) tb.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return; const d = b.dataset; const de = (id) => items.find((m) => String(m.id) === id);
      try {
        if (d.cbConciliar) {
          const m = de(d.cbConciliar); const s = c.querySelector(`[data-cb-cual="${m.id}"]`); const id = s ? Number(s.value) : m.candidatos[0].id;
          if (!id) { toast('Elegí cuál es', 'error'); s.focus(); return; } b.disabled = true; await conciliar(m, m.candidatos[0].tipo, [id]); recargar();
        } else if (d.cbBuscar) buscar(de(d.cbBuscar), recargar); else if (d.cbCobrar) await cargarCobro(de(d.cbCobrar), recargar); else if (d.cbAparte) aparte(de(d.cbAparte), recargar);
        else if (d.cbDeshacer) { if (await DovaTurnos.confirmar('Deshacer', 'El movimiento vuelve a «Por resolver». El cobro o la compra no se borra.', 'Deshacer')) { await DOVA.post(`/conciliacion/movimientos/${d.cbDeshacer}/deshacer`, {}); recargar(); } } else if (d.cbQuitar) { if (await DovaTurnos.confirmar('Quitar el extracto', 'Se quitan los movimientos cargados con este archivo. Podés volver a cargarlo.', 'Quitar')) { await DOVA.del(`/conciliacion/extractos/${d.cbQuitar}`); recargar(); } }
      } catch (ex) { toast(ex.message, 'error'); b.disabled = false; }
    });
  }
  return { seccion };
})();
window.DovaConciliacion = DovaConciliacion;
