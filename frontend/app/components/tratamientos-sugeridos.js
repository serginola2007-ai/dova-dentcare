/* Lista sugerida de tratamientos (Catálogo → Tratamientos y precios → "Lista sugerida"):
   los más comunes de un consultorio, con categoría y duración. La clínica solo escribe el
   precio de los que hace; los que quedan sin precio no se cargan. Guarda con la misma
   importación de Excel, así que nunca repite ni pisa un tratamiento que ya existe. */
(function () {
  'use strict';
  const { esc, toast } = DovaAyudantes;
  const LISTA = [
    ['Diagnóstico', [['Consulta y diagnóstico', 30], ['Urgencia odontológica', 30], ['Radiografía periapical', 10]]],
    ['Prevención', [['Limpieza dental (profilaxis)', 45], ['Aplicación de flúor', 20], ['Sellante de fosas y fisuras', 20]]],
    ['Operatoria', [['Restauración con resina (1 cara)', 45], ['Restauración con resina (2 caras)', 60], ['Restauración con resina (3 caras)', 75], ['Reconstrucción de corona con resina', 90]]],
    ['Endodoncia', [['Endodoncia unirradicular', 90], ['Endodoncia birradicular', 105], ['Endodoncia multirradicular', 120], ['Retratamiento de conducto', 120]]],
    ['Periodoncia', [['Raspado y alisado por cuadrante', 60], ['Gingivectomía', 60]]],
    ['Cirugía', [['Extracción simple', 30], ['Extracción compleja', 60], ['Extracción de muela de juicio', 60], ['Frenectomía', 45]]],
    ['Prótesis', [['Corona de porcelana', 60], ['Perno muñón', 60], ['Incrustación', 60], ['Prótesis removible parcial', 60], ['Prótesis total', 60], ['Placa de descanso', 45]]],
    ['Implantes', [['Implante dental', 120], ['Corona sobre implante', 60]]],
    ['Estética', [['Blanqueamiento en consultorio', 90], ['Blanqueamiento domiciliario', 30], ['Carilla de resina', 60], ['Carilla de porcelana', 60]]],
    ['Ortodoncia', [['Instalación de brackets', 120], ['Control de ortodoncia', 30], ['Retenedor', 30]]],
    ['Odontopediatría', [['Consulta infantil', 30], ['Pulpotomía', 45], ['Extracción de diente de leche', 20]]],
  ];
  const clave = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const celda = (v) => `"${String(v).replace(/"/g, '""')}"`;

  async function abrir(alTerminar) {
    let ya;
    try { ya = new Set((await DOVA.get('/tratamientos?incluirInactivos=true')).map((t) => clave(t.nombre))); } catch (e) { toast(e.message, 'error'); return; }
    const grupos = LISTA.map(([cat, ts]) => [cat, ts.filter(([n]) => !ya.has(clave(n)))]).filter(([, ts]) => ts.length);
    Vistas.abrirModal(`<div class="dova-imp">
      <h3>Lista sugerida de tratamientos</h3>
      <p class="dova-nota">Escribí el precio de los que hacen en la clínica. Los que dejes vacíos no se cargan. Después podés cambiar todo.</p>
      ${grupos.length ? `<form data-sug>
        <div class="dova-imp-tabla"><table class="dova-tabla"><thead><tr><th>Tratamiento</th><th>Duración (min)</th><th>Precio (Gs.)</th></tr></thead><tbody>
          ${grupos.map(([cat, ts]) => `<tr><th colspan="3" scope="colgroup">${esc(cat)}</th></tr>${ts.map(([n, d]) => `<tr data-fila data-cat="${esc(cat)}" data-nombre="${esc(n)}">
            <td>${esc(n)}</td><td><input type="number" min="5" max="480" step="5" value="${d}" data-dur aria-label="Duración de ${esc(n)}" /></td>
            <td><input type="text" inputmode="numeric" data-precio placeholder="Sin precio" aria-label="Precio de ${esc(n)}" /></td></tr>`).join('')}`).join('')}
        </tbody></table></div>
        <p class="dova-error-text" data-error hidden></p>
        <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary" data-ok disabled>Cargar tratamientos</button></div>
      </form>` : '<p>Ya tenés cargados todos los de la lista.</p><div class="dova-modal-actions"><button type="button" class="dova-btn-primary" data-cerrar-modal>Listo</button></div>'}
    </div>`);
    const form = document.querySelector('[data-sug]'); if (!form) return;
    const ok = form.querySelector('[data-ok]'); const err = form.querySelector('[data-error]');
    const elegidas = () => [...form.querySelectorAll('[data-fila]')].filter((f) => f.querySelector('[data-precio]').value.trim());
    form.addEventListener('input', (e) => {
      if (e.target.matches('[data-precio]')) { const n = e.target.value.replace(/\D/g, '').slice(0, 10); e.target.value = n ? Number(n).toLocaleString('es-PY') : ''; }
      const n = elegidas().length; ok.disabled = !n; ok.textContent = n ? `Cargar ${n} tratamiento${n === 1 ? '' : 's'}` : 'Cargar tratamientos';
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const filas = elegidas().map((f) => [f.dataset.nombre, f.querySelector('[data-precio]').value.replace(/\D/g, ''), f.dataset.cat, f.querySelector('[data-dur]').value]);
      const csv = [['Tratamiento', 'Precio', 'Categoría', 'Duración'], ...filas].map((f) => f.map(celda).join(',')).join('\n');
      const fd = new FormData(); fd.append('modo', 'importar'); fd.append('existentes', 'saltar');
      fd.append('archivo', new Blob([`\ufeff${csv}`], { type: 'text/csv' }), 'lista-sugerida.csv');
      ok.disabled = true;
      try {
        const r = await DOVA.postForm('/tratamientos/importar', fd);
        if (!r.creados) throw new Error(r.errores && r.errores.length ? r.errores[0].errores[0] : 'No se cargó ningún tratamiento');
        document.getElementById('modal-root').innerHTML = '';
        toast(`${r.creados} tratamiento${r.creados === 1 ? '' : 's'} cargado${r.creados === 1 ? '' : 's'}`, 'ok');
        if (alTerminar) alTerminar();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; ok.disabled = false; }
    });
  }
  window.DovaTratamientosSugeridos = { abrir };
}());
