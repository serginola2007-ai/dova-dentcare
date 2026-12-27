/* Fichas repetidas: DOVA propone las posibles, se comparan lado a lado, se elige cuál queda y se unen. Se puede deshacer.
   DovaUnir.abrir({ alCambiar, verFicha })  lista (Pacientes)     DovaUnir.elegir(id, alUnir)  desde una ficha */
window.DovaUnir = (() => {
  const { esc, toast, fmtFecha, fmtGs } = DovaAyudantes;
  const X = () => DovaExt;
  const puede = () => DOVA.tienePermiso('pacientes.delete') && DOVA.tienePermiso('pacientes.edit');
  const error = (e) => toast(e.message, 'error');
  const linea = (f) => [f.ci ? `C.I. ${esc(f.ci)}` : 'Sin C.I.', f.fechaNacimiento ? `Nació el ${fmtFecha(f.fechaNacimiento)}` : '', f.telefono ? esc(f.telefono) : 'Sin teléfono', `Cargada el ${fmtFecha(f.creadoEn)}`].filter(Boolean).join(' · ');

  async function abrir({ alCambiar = () => {}, verFicha } = {}) {
    let r; try { r = await DOVA.get('/pacientes/repetidos'); } catch (e) { error(e); return; }
    const volver = () => { alCambiar(); abrir({ alCambiar, verFicha }); };
    const box = X().modal('Fichas repetidas', `
      <p class="dova-nota">Pacientes que podrían estar cargados dos veces. Compará antes de unir: con el mismo nombre también puede haber dos personas.</p>
      ${r.total > r.pares.length ? `<p class="dova-nota">Se muestran ${r.pares.length} de ${r.total}. Al resolver estas aparecen las que siguen.</p>` : ''}
      <ul class="dova-unir-lista">${r.pares.map((x, i) => `<li>
        <div><p><strong>${esc(x.a.nombre)}</strong><br><span class="dova-nota">${linea(x.a)}</span></p><p><strong>${esc(x.b.nombre)}</strong><br><span class="dova-nota">${linea(x.b)}</span></p></div>
        <div class="dova-unir-acc">${X().badge(x.motivo, 'info')}<button type="button" class="dova-btn-secundario" data-comparar="${i}">Comparar</button><button type="button" class="dova-btn-link" data-distintos="${i}">No son la misma persona</button></div></li>`).join('')
        || '<li class="dova-unir-vacio">No hay fichas repetidas a la vista.</li>'}</ul>
      ${r.uniones.length ? `<details class="dova-unir-hechas"><summary>Fichas ya unidas (${r.uniones.length})</summary><ul>${r.uniones.map((u) => `<li><span><strong>${esc(u.paciente)}</strong>${u.unida !== u.paciente ? ` (antes también «${esc(u.unida)}»)` : ''}<br><span class="dova-nota">${fmtFecha(u.creadoEn)} · ${esc(u.usuario || '-')}${u.deshechaEn ? ` · Deshecha el ${fmtFecha(u.deshechaEn)} por ${esc(u.deshechaPor || '-')}` : ''}</span></span>
        ${u.deshechaEn ? '' : `<button type="button" class="dova-btn-link" data-deshacer="${u.id}">Deshacer</button>`}</li>`).join('')}</ul></details>` : ''}
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button></div>`, { ancho: 'ancho' });
    box.addEventListener('click', async (ev) => {
      const c = ev.target.closest('[data-comparar]'); const d = ev.target.closest('[data-distintos]'); const u = ev.target.closest('[data-deshacer]');
      if (c) { const x = r.pares[c.dataset.comparar]; comparar(x.a.id, x.b.id, { alUnir: volver, alVolver: () => abrir({ alCambiar, verFicha }) }); return; }
      const b = d || u; if (!b) return;
      if (u && u.dataset.seguro !== '1') { u.dataset.seguro = '1'; u.textContent = 'Confirmar: separar otra vez'; return; }
      b.disabled = true;
      try {
        if (d) { const x = r.pares[d.dataset.distintos]; await DOVA.post('/pacientes/repetidos/distintos', { a: x.a.id, b: x.b.id }); toast('Listo, no se vuelven a proponer', 'ok'); }
        else { await DOVA.post(`/pacientes/uniones/${u.dataset.deshacer}/deshacer`, {}); toast('Las fichas quedaron separadas como antes', 'ok'); }
        volver();
      } catch (e) { error(e); b.disabled = false; }
    });
  }

  const columna = (f, queda) => `<div class="dova-unir-ficha ${queda ? 'dova-unir-queda' : ''}">
    <p class="dova-unir-rol">${queda ? 'Queda' : 'Se une'}</p><h4>${esc(f.nombre)} ${esc(f.apellido)}</h4>
    <dl><dt>C.I.</dt><dd>${esc(f.ci || '-')}</dd><dt>Nacimiento</dt><dd>${f.fechaNacimiento ? fmtFecha(f.fechaNacimiento) : '-'}</dd><dt>Teléfono</dt><dd>${esc(f.telefono || '-')}</dd><dt>Correo</dt><dd>${esc(f.email || '-')}</dd><dt>Cargada</dt><dd>${fmtFecha(f.creadoEn)}</dd>
      <dt>${f.saldo < 0 ? 'A favor' : 'Debe'}</dt><dd>${fmtGs(Math.abs(f.saldo))}</dd>${f.tiene.map((t) => `<dt>${esc(t.que)}</dt><dd>${t.cantidad}</dd>`).join('')}</dl></div>`;

  async function comparar(a, b, { alUnir = () => {}, alVolver } = {}) {
    let v; try { v = await DOVA.get(`/pacientes/${a}/unir/${b}`); } catch (e) { error(e); return; }
    const NOMBRE = { alergias: 'alergias', medicamentos: 'medicamentos', antecedentes_medicos: 'antecedentes médicos', antecedentes_odontologicos: 'antecedentes odontológicos', observaciones: 'observaciones', contacto_emergencia: 'contacto de emergencia' };
    const alerta = [v.cedulasDistintas ? 'Las cédulas son distintas.' : '', v.nacimientoDistinto ? 'Las fechas de nacimiento son distintas.' : ''].filter(Boolean).join(' ');
    const box = X().modal('Unir fichas', `
      ${alerta ? `<p class="dova-nota dova-nota-alerta">${alerta} Probablemente sean dos personas.</p>` : ''}
      <div class="dova-unir-par">${columna(v.queda, true)}${columna(v.seUne, false)}</div>
      <p><button type="button" class="dova-btn-link" data-invertir>Que quede la otra</button></p>
      <ul class="dova-lista-simple">
        <li>Turnos, cobros, historia clínica, fotos y todo lo demás pasa a la ficha que queda.</li>
        <li>Después de unir, ${v.saldoFinal < 0 ? 'tiene a favor' : 'debe'} <strong>${fmtGs(Math.abs(v.saldoFinal))}</strong>.</li>
        ${v.seCompleta ? `<li>Le faltaba ${DovaAyudantes.cant(v.seCompleta, 'dato(s)')}: se completa con la otra.</li>` : ''}
        ${v.textosSumados.length ? `<li>Se suman: ${v.textosSumados.map((k) => NOMBRE[k]).join(', ')}.</li>` : ''}
        <li>No se borra nada y se puede deshacer desde Pacientes → «Fichas repetidas».</li></ul>
      ${v.cedulasDistintas ? '<label class="dova-check"><input type="checkbox" data-misma /> Revisé los documentos: es la misma persona</label>' : ''}
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" ${alVolver ? 'data-volver' : 'data-cerrar-modal'}>${alVolver ? 'Volver' : 'Cancelar'}</button><button type="button" class="dova-btn-primary" data-unir ${v.cedulasDistintas ? 'disabled' : ''}>Unir fichas</button></div>`, { ancho: 'ancho' });
    const boton = box.querySelector('[data-unir]'); const misma = box.querySelector('[data-misma]');
    if (misma) misma.addEventListener('change', () => { boton.disabled = !misma.checked; });
    if (alVolver) box.querySelector('[data-volver]').addEventListener('click', alVolver);
    box.querySelector('[data-invertir]').addEventListener('click', () => comparar(b, a, { alUnir, alVolver }));
    boton.addEventListener('click', async () => {
      boton.disabled = true;
      try {
        const r = await DOVA.post(`/pacientes/${a}/unir`, { otroId: b, cedulasDistintas: !!(misma && misma.checked) });
        X().cerrarModal(); toast('Fichas unidas', 'ok'); alUnir(r);
      } catch (e) { error(e); boton.disabled = false; }
    });
  }

  // Desde una ficha: buscar la otra.
  function elegir(id, alUnir) {
    const box = X().modal('Unir con otra ficha', `<p class="dova-nota">Buscá la ficha repetida de este mismo paciente.</p>
      <div class="dova-ext-campo"><label for="unir-q">Nombre, C.I. o teléfono</label><input id="unir-q" type="search" autocomplete="off" /></div>
      <ul class="dova-unir-lista" data-res aria-live="polite"></ul>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button></div>`);
    const q = box.querySelector('#unir-q'); const res = box.querySelector('[data-res]'); let n = 0; let espera;
    q.focus();
    q.addEventListener('input', () => {
      clearTimeout(espera); espera = setTimeout(async () => {
        const t = q.value.trim(); const yo = ++n; if (t.length < 2) { res.innerHTML = ''; return; }
        let l; try { const d = await DOVA.get(`/pacientes?pageSize=10&q=${encodeURIComponent(t)}`); l = (d.data || d).filter((p) => String(p.id) !== String(id)); } catch (e) { error(e); return; }
        if (yo !== n) return;
        res.innerHTML = l.map((p) => `<li><div><p><strong>${esc(p.nombre)} ${esc(p.apellido)}</strong><br><span class="dova-nota">${linea({ ci: p.ci, telefono: p.telefono, fechaNacimiento: p.fecha_nacimiento, creadoEn: p.creado_en })}</span></p></div><div class="dova-unir-acc"><button type="button" class="dova-btn-secundario" data-con="${p.id}">Comparar</button></div></li>`).join('') || '<li class="dova-unir-vacio">No se encontraron otros pacientes.</li>';
      }, 250);
    });
    res.addEventListener('click', (ev) => { const b = ev.target.closest('[data-con]'); if (b) comparar(id, b.dataset.con, { alUnir, alVolver: () => elegir(id, alUnir) }); });
  }

  return { abrir, elegir, comparar, puede };
})();
