/* Actualizar precios de a muchos (Catálogo → Tratamientos y precios, y cada lista de precios).
   Paso 1: elegir categoría, porcentaje o monto, redondeo y cuándo.
   Paso 2: vista previa con el precio actual y el nuevo; se pueden destildar tratamientos.
   Historial: cada ajuste se puede deshacer (o cancelar, si estaba programado). */
(function () {
  'use strict';
  const { esc, toast, fmtGs, fmtFecha } = DovaAyudantes;
  const X = window.DovaExt;
  const REDONDEOS = [[0, 'Sin redondear'], [100, 'A 100'], [500, 'A 500'], [1000, 'A 1.000'], [5000, 'A 5.000'], [10000, 'A 10.000']];
  const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date());
  const signo = (n) => (n > 0 ? '+' : '');
  const textoRegla = (a) => (a.tipo === 'porcentaje' ? `${signo(a.valor)}${DovaAyudantes.fmtPct(a.valor)}` : `${signo(a.valor)}${fmtGs(a.valor)}`) + (a.redondeo ? `, redondeo a ${fmtGs(a.redondeo).replace('Gs.\u00a0', '')}` : '');

  async function abrir({ listaId = null, listaNombre = '' } = {}, alTerminar) {
    const trats = await DOVA.get('/tratamientos').catch(() => []);
    const categorias = [...new Set(trats.map((t) => t.categoria || '').filter(Boolean))].sort();
    const destino = listaId ? `la lista «${esc(listaNombre)}»` : 'los precios de la clínica';
    Vistas.abrirModal(`<div class="dova-imp dova-precios">
      <h3>Actualizar precios</h3>
      <p class="dova-nota">Cambia ${destino} de varios tratamientos a la vez. Los presupuestos, planes de cuotas y cargos ya hechos conservan su precio.</p>
      <form data-p-form class="dova-precios-form">
        <div><label for="pm-cat">Tratamientos</label><select id="pm-cat" name="categoria"><option value="">Todos</option>${categorias.map((c) => `<option value="${esc(c)}">Categoría: ${esc(c)}</option>`).join('')}</select></div>
        <div><label for="pm-tipo">Ajuste</label><select id="pm-tipo" name="tipo"><option value="porcentaje">Porcentaje</option><option value="monto">Monto fijo (Gs.)</option></select></div>
        <div><label for="pm-valor" data-p-valor-label>Cuánto (%; negativo para bajar)</label><input id="pm-valor" name="valor" data-monto="mixto" type="number" step="0.01" required placeholder="Ej.: 10" /></div>
        <div><label for="pm-red">Redondeo</label><select id="pm-red" name="redondeo">${REDONDEOS.map(([v, t]) => `<option value="${v}" ${v === 1000 ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div><label for="pm-cuando">Cuándo</label><select id="pm-cuando" name="cuando"><option value="ahora">Ahora</option><option value="fecha">Desde una fecha</option></select></div>
        <div data-p-fecha hidden><label for="pm-fecha">Fecha</label><input id="pm-fecha" name="aplicarEl" type="date" min="${hoy()}" /></div>
        <div class="dova-precios-ancho"><label for="pm-motivo">Motivo (opcional)</label><input id="pm-motivo" name="motivo" maxlength="200" placeholder="Ej.: actualización anual" /></div>
        <p class="dova-error-text dova-precios-ancho" data-p-error hidden></p>
        <div class="dova-modal-actions dova-precios-ancho"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button class="dova-btn-primary">Ver cambios</button></div>
      </form>
      <div data-p-previa></div>
    </div>`);
    const caja = document.querySelector('.dova-precios');
    const form = caja.querySelector('[data-p-form]');
    const err = caja.querySelector('[data-p-error]');
    const previa = caja.querySelector('[data-p-previa]');
    form.tipo.addEventListener('change', () => { caja.querySelector('[data-p-valor-label]').textContent = form.tipo.value === 'monto' ? 'Cuánto (Gs.; negativo para bajar)' : 'Cuánto (%; negativo para bajar)'; });
    form.cuando.addEventListener('change', () => { const f = form.cuando.value === 'fecha'; caja.querySelector('[data-p-fecha]').hidden = !f; form.aplicarEl.required = f; });

    let regla = null;
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      regla = { listaId, categoria: form.categoria.value || null, tipo: form.tipo.value, valor: form.valor.value, redondeo: Number(form.redondeo.value) };
      try {
        const v = await DOVA.post('/tratamientos/precios/vista-previa', regla);
        if (!v.filas.length) { previa.innerHTML = '<p class="dova-nota">No hay tratamientos para ajustar con ese filtro.</p>'; return; }
        const programar = form.cuando.value === 'fecha';
        previa.innerHTML = `<div class="dova-imp-revision">
          <p>${v.cambian}</strong> de ${DovaAyudantes.cant(v.filas.length, 'tratamiento(s)')} con precio nuevo. Destildá los que no querés tocar.</p>
          <div class="dova-imp-tabla"><table class="dova-tabla"><thead><tr><th><input type="checkbox" data-p-todos checked aria-label="Elegir todos" /></th><th>Tratamiento</th><th>Actual</th><th>Nuevo</th><th>Diferencia</th></tr></thead><tbody>
          ${v.filas.map((f) => `<tr><td><input type="checkbox" data-p-id="${f.tratamientoId}" ${f.diferencia ? 'checked' : 'disabled'} aria-label="${esc(f.nombre)}" /></td><td>${esc(f.nombre)}${f.categoria ? ` <span class="dova-nota">${esc(f.categoria)}</span>` : ''}</td><td>${fmtGs(f.actual)}</td><td><strong>${fmtGs(f.nuevo)}</strong></td><td>${f.diferencia ? `${signo(f.diferencia)}${fmtGs(f.diferencia)}` : '<span class="dova-nota">Igual</span>'}</td></tr>`).join('')}
          </tbody></table></div>
          ${programar ? `<p class="dova-nota">Se aplica solo el ${esc(fmtFecha(form.aplicarEl.value))}, con los precios que haya ese día. Hasta entonces se puede cancelar desde «Historial de precios».</p>` : ''}
          <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="button" class="dova-btn-primary" data-p-aplicar>${programar ? 'Programar' : 'Aplicar'} a ${v.cambian}</button></div>
        </div>`;
        previa.querySelector('[data-cerrar-modal]').addEventListener('click', () => { document.getElementById('modal-root').innerHTML = ''; });
        const marcas = () => [...previa.querySelectorAll('[data-p-id]')].filter((x) => x.checked && !x.disabled);
        const contar = () => { previa.querySelector('[data-p-aplicar]').textContent = `${programar ? 'Programar' : 'Aplicar'} a ${marcas().length}`; };
        previa.querySelectorAll('[data-p-id]').forEach((x) => x.addEventListener('change', contar));
        previa.querySelector('[data-p-todos]').addEventListener('change', (ev) => { previa.querySelectorAll('[data-p-id]:not([disabled])').forEach((x) => { x.checked = ev.target.checked; }); contar(); });
        previa.querySelector('[data-p-aplicar]').addEventListener('click', async (ev) => {
          const ids = marcas().map((x) => Number(x.dataset.pId));
          if (!ids.length) { toast('Elegí al menos un tratamiento', 'error'); return; }
          ev.target.disabled = true;
          try {
            const r = await DOVA.post('/tratamientos/precios/ajustes', { ...regla, tratamientoIds: ids, aplicarEl: programar ? form.aplicarEl.value : null, motivo: form.motivo.value || null });
            document.getElementById('modal-root').innerHTML = '';
            toast(r.estado === 'programado' ? `Ajuste programado para el ${fmtFecha(r.aplicarEl)}` : `${DovaAyudantes.cant(r.cambiados, 'precio(s) actualizado(s)')}`, 'ok');
            if (alTerminar) alTerminar();
          } catch (e2) { ev.target.disabled = false; toast(e2.message, 'error'); }
        });
        previa.scrollIntoView({ block: 'nearest' });
      } catch (e2) { err.textContent = e2.message; err.hidden = false; }
    });
  }

  async function historial(alTerminar) {
    let lista = [];
    try { lista = await DOVA.get('/tratamientos/precios/ajustes'); } catch (e) { toast(e.message, 'error'); return; }
    const estado = (a) => ({ aplicado: X.badge('Aplicado', 'ok'), programado: X.badge(`Programado ${fmtFecha(a.aplicar_el)}`, 'atencion'), deshecho: X.badge('Deshecho', 'info'), cancelado: X.badge('Cancelado', 'info') }[a.estado] || esc(a.estado));
    Vistas.abrirModal(`<div class="dova-imp dova-precios">
      <h3>Historial de precios</h3>
      ${lista.length ? `<div class="dova-imp-tabla"><table class="dova-tabla"><thead><tr><th>Fecha</th><th>Precios</th><th>Ajuste</th><th>Cambiaron</th><th>Estado</th><th></th></tr></thead><tbody>
      ${lista.map((a) => `<tr><td>${esc(fmtFecha(String(a.creado_en).slice(0, 10)))}<br><span class="dova-nota">${esc(a.creado_por_nombre || '')}</span></td><td>${a.lista ? esc(a.lista) : 'De la clínica'}${a.motivo ? `<br><span class="dova-nota">${esc(a.motivo)}</span>` : ''}</td><td>${esc(textoRegla(a))}</td><td>${a.estado === 'programado' ? `${a.elegidos} elegidos` : a.cambiados}</td><td>${estado(a)}</td>
        <td>${a.cambiados ? `<button type="button" class="dova-btn-link" data-h-ver="${a.id}">Ver</button>` : ''}${a.estado === 'aplicado' ? ` <button type="button" class="dova-btn-link" data-h-deshacer="${a.id}">Deshacer</button>` : ''}${a.estado === 'programado' ? ` <button type="button" class="dova-btn-link" data-h-deshacer="${a.id}">Cancelar</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="dova-nota">Todavía no se actualizaron precios de a muchos.</p>'}
      <div data-h-detalle></div>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button></div>
    </div>`);
    const caja = document.querySelector('.dova-precios');
    caja.querySelectorAll('[data-h-ver]').forEach((b) => b.addEventListener('click', async () => {
      const items = await DOVA.get(`/tratamientos/precios/ajustes/${b.dataset.hVer}`).catch((e) => { toast(e.message, 'error'); return []; });
      caja.querySelector('[data-h-detalle]').innerHTML = `<div class="dova-imp-revision"><div class="dova-imp-tabla"><table class="dova-tabla"><thead><tr><th>Tratamiento</th><th>Antes</th><th>Después</th></tr></thead><tbody>${items.map((i) => `<tr><td>${esc(i.nombre)}</td><td>${fmtGs(i.antes)}</td><td>${fmtGs(i.despues)}</td></tr>`).join('')}</tbody></table></div></div>`;
    }));
    caja.querySelectorAll('[data-h-deshacer]').forEach((b) => b.addEventListener('click', async () => {
      const a = lista.find((x) => String(x.id) === b.dataset.hDeshacer);
      const prog = a.estado === 'programado';
      const si = await DovaTurnos.confirmar(prog ? 'Cancelar el ajuste programado' : 'Deshacer el ajuste', prog ? '<p>El ajuste no se va a aplicar.</p>' : '<p>Los precios vuelven a como estaban antes de este ajuste. Si alguien cambió un precio después, ese se respeta.</p>', prog ? 'Cancelar ajuste' : 'Deshacer');
      if (!si) return;
      try {
        const r = await DOVA.post(`/tratamientos/precios/ajustes/${a.id}/deshacer`);
        toast(prog ? 'Ajuste cancelado' : `${DovaAyudantes.cant(r.revertidos, 'precio(s) restaurado(s)')}${r.conservados ? `; ${r.conservados} se respetaron porque se cambiaron después` : ''}`, 'ok');
        if (alTerminar) alTerminar();
        historial(alTerminar);
      } catch (e) { toast(e.message, 'error'); }
    }));
  }

  window.DovaPrecios = { abrir, historial };
})();
