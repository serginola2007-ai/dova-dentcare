/* Pasar los turnos de un odontólogo a otros (Catálogo → Odontólogos → «Pasar turnos»).
   Paso 1: período y a quién (automático = el que esté libre a esa misma hora).
   Paso 2: cada turno con el odontólogo propuesto (se puede cambiar o dejar sin pasar);
           opcional: pasar también sus pacientes en curso.
   Paso 3: resultado con el aviso de WhatsApp de cada paciente y, si no le quedan turnos,
           «Desactivar». */
(function () {
  'use strict';
  const { esc, toast, fmtFecha } = DovaAyudantes;
  const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date());
  const cerrar = () => { const r = document.getElementById('modal-root'); if (r) r.innerHTML = ''; };

  async function abrir(odo, alTerminar) {
    const odos = (await DOVA.get('/odontologos').catch(() => [])).filter((o) => o.activo !== false && o.id !== odo.id);
    if (!odos.length) { toast('No hay otro odontólogo activo para pasarle los turnos', 'error'); return; }
    Vistas.abrirModal(`<div class="dova-imp dova-pasar">
      <h3>Pasar turnos de ${esc(odo.nombre)}</h3>
      <p class="dova-nota">Los turnos mantienen el día y la hora; solo cambia quién atiende. DOVA propone a quien esté libre a esa hora (primero el que ya atendió al paciente).</p>
      <form data-t-form class="dova-precios-form">
        <div><label for="pt-desde">Desde</label><input id="pt-desde" type="date" name="desde" value="${hoy()}" min="${hoy()}" required /></div>
        <div><label for="pt-hasta">Hasta (opcional)</label><input id="pt-hasta" type="date" name="hasta" min="${hoy()}" /></div>
        <div><label for="pt-dest">A quién</label><select id="pt-dest" name="destinoId"><option value="">Automático (el que esté libre)</option>${odos.map((o) => `<option value="${o.id}">${esc(o.nombre)}</option>`).join('')}</select></div>
        <p class="dova-error-text dova-precios-ancho" data-t-error hidden></p>
        <div class="dova-modal-actions dova-precios-ancho"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button class="dova-btn-primary">Ver turnos</button></div>
      </form>
      <div data-t-previa></div>
    </div>`);
    const caja = document.querySelector('.dova-pasar');
    const form = caja.querySelector('[data-t-form]');
    const err = caja.querySelector('[data-t-error]');
    const previa = caja.querySelector('[data-t-previa]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const q = new URLSearchParams({ origenId: odo.id, desde: form.desde.value });
      if (form.hasta.value) q.set('hasta', form.hasta.value);
      if (form.destinoId.value) q.set('destinoId', form.destinoId.value);
      let v;
      try { v = await DOVA.get(`/agenda/pasar?${q}`); } catch (e2) { err.textContent = e2.message; err.hidden = false; return; }
      const ec = v.enCurso; const totalCurso = ec.planes + ec.controles + ec.controlesPostoperatorios + ec.ortodoncia + ec.listaEspera;
      const partes = [[ec.planes, 'plan(es) de tratamiento'], [ec.controles, 'control(es) periódico(s)'], [ec.controlesPostoperatorios, 'control(es) después de un tratamiento'], [ec.ortodoncia, 'caso(s) de ortodoncia'], [ec.listaEspera, 'en lista de espera']].filter(([n]) => n).map(([n, t]) => DovaAyudantes.cant(n, t));
      previa.innerHTML = `<div class="dova-imp-revision">
        ${v.turnos.length ? `<p>${DovaAyudantes.cant(v.turnos.length, 'turno(s) pendiente(s)', true)}: <strong>${v.conLugar}</strong> con alguien libre${v.sinLugar ? `, <strong>${v.sinLugar}</strong> sin nadie libre a esa hora (quedan con ${esc(odo.nombre)} para reprogramarlos)` : ''}.</p>
        <div class="dova-imp-tabla"><table class="dova-tabla"><thead><tr><th>Turno</th><th>Paciente</th><th>Pasa a</th></tr></thead><tbody>
        ${v.turnos.map((t) => `<tr><td>${esc(fmtFecha(t.fecha))} ${esc(t.hora)}</td><td>${esc(t.paciente)}${t.tratamiento ? `<br><span class="dova-nota">${esc(t.tratamiento)}</span>` : ''}</td>
          <td>${t.libres.length ? `<select data-t-turno="${t.turnoId}" aria-label="Pasa a"><option value="">No pasar</option>${t.libres.map((o) => `<option value="${o.id}" ${t.propuesto && t.propuesto.id === o.id ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select>` : '<span class="dova-nota">Nadie libre: reprogramar</span>'}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="dova-nota">No tiene turnos pendientes en ese período.</p>'}
        ${totalCurso ? `<div class="dova-ext-caja"><label class="dova-ext-check"><input type="checkbox" data-t-curso /> Pasar también sus pacientes en curso: ${esc(partes.join(', '))}</label>
          <div data-t-curso-dest hidden><label for="pt-curso">A</label><select id="pt-curso">${odos.map((o) => `<option value="${o.id}" ${String(o.id) === form.destinoId.value ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select></div></div>` : ''}
        <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-t-cancelar>Cancelar</button><button type="button" class="dova-btn-primary" data-t-aplicar>Pasar</button></div>
      </div>`;
      previa.querySelector('[data-t-cancelar]').addEventListener('click', cerrar);
      const curso = previa.querySelector('[data-t-curso]');
      if (curso) curso.addEventListener('change', () => { previa.querySelector('[data-t-curso-dest]').hidden = !curso.checked; });
      previa.querySelector('[data-t-aplicar]').addEventListener('click', async (ev) => {
        const asignaciones = [...previa.querySelectorAll('[data-t-turno]')].filter((s) => s.value).map((s) => ({ turnoId: Number(s.dataset.tTurno), odontologoId: Number(s.value) }));
        const pacientesA = curso && curso.checked ? Number(previa.querySelector('#pt-curso').value) : null;
        if (!asignaciones.length && !pacientesA) { toast('No hay nada elegido para pasar', 'error'); return; }
        ev.target.disabled = true;
        try {
          const r = await DOVA.post('/agenda/pasar', { origenId: odo.id, asignaciones, pacientesA });
          resultado(odo, r, alTerminar);
          if (alTerminar) alTerminar();
        } catch (e2) { ev.target.disabled = false; toast(e2.message, 'error'); }
      });
      previa.scrollIntoView({ block: 'nearest' });
    });
  }

  function resultado(odo, r, alTerminar) {
    const p = r.pacientes;
    const movidos = p ? Object.values(p).reduce((a, n) => a + n, 0) : 0;
    Vistas.abrirModal(`<div class="dova-imp dova-pasar">
      <h3>Turnos pasados</h3>
      <p>${DovaAyudantes.cant(r.pasados.length, 'turno(s) pasado(s)', true)}${r.fallidos.length ? ` · <strong>${r.fallidos.length}</strong> no se pudieron` : ''}${p ? ` · ${DovaAyudantes.cant(movidos, 'registro(s)')} de pacientes en curso pasados` : ''}.
        ${r.quedan ? `A ${esc(odo.nombre)} le quedan ${DovaAyudantes.cant(r.quedan, 'turno(s)')} por delante.` : `A ${esc(odo.nombre)} no le quedan turnos por delante.`}</p>
      ${r.pasados.length ? `<p class="dova-nota">Avisale a cada paciente quién lo va a atender:</p><div class="dova-imp-tabla"><table class="dova-tabla"><thead><tr><th>Turno</th><th>Paciente</th><th>Lo atiende</th><th></th></tr></thead><tbody>
        ${r.pasados.map((t) => `<tr><td>${esc(fmtFecha(t.fecha))} ${esc(t.hora)}</td><td>${esc(t.paciente)}</td><td>${esc(t.destino)}</td><td>${window.DovaExt.linkWhatsapp(t.whatsapp, 'Avisar por WhatsApp')}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      ${r.fallidos.length ? `<details><summary>No se pudieron pasar (${r.fallidos.length})</summary><ul class="dova-imp-lista">${r.fallidos.map((f) => `<li>Turno #${f.turnoId}: ${esc(f.motivo)}</li>`).join('')}</ul></details>` : ''}
      <div class="dova-modal-actions">${!r.quedan && odo.activo !== false ? `<button type="button" class="dova-btn-secundario" data-t-desactivar>Desactivar a ${esc(odo.nombre)}</button>` : ''}<button type="button" class="dova-btn-primary" data-cerrar-modal>Listo</button></div>
    </div>`);
    const b = document.querySelector('[data-t-desactivar]');
    if (b) b.addEventListener('click', async () => {
      try { await DOVA.put(`/odontologos/${odo.id}`, { activo: false }); toast(`${odo.nombre} quedó inactivo`, 'ok'); cerrar(); if (alTerminar) alTerminar(); } catch (e) { toast(e.message, 'error'); }
    });
  }

  window.DovaPasarTurnos = { abrir };
})();
