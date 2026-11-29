/* Importar la lista de tratamientos y precios desde Excel o CSV
   (Catálogo → Tratamientos y precios → "Importar desde Excel").
   Paso 1: elegir el archivo → DOVA lo revisa sin guardar nada.
   Paso 2: ver errores, los que ya existen y los cambios de precio → "Importar". */
(function () {
  'use strict';
  const { esc, toast, fmtGs } = DovaAyudantes;
  const lista = (items, fn) => `<ul class="dova-imp-lista">${items.map(fn).join('')}</ul>`;

  function abrir(alTerminar) {
    let archivo = null;
    Vistas.abrirModal(`<div class="dova-imp">
      <h3>Importar tratamientos y precios</h3>
      <p class="dova-nota">Subí tu lista de precios (Excel .xlsx o CSV). La primera fila tiene que tener los títulos; hacen falta al menos «Tratamiento» y «Precio». Antes de guardar, DOVA te muestra cómo la leyó.</p>
      <p><button type="button" class="dova-btn-link" data-plantilla>Descargar planilla modelo</button></p>
      <form data-imp-form>
        <label for="impt-archivo">Archivo</label>
        <input id="impt-archivo" type="file" name="archivo" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
        <fieldset class="dova-imp-dup"><legend>Si el tratamiento ya existe en DOVA (mismo nombre)</legend>
          <label class="dova-check"><input type="radio" name="existentes" value="saltar" checked /> No tocarlo</label>
          <label class="dova-check"><input type="radio" name="existentes" value="actualizar" /> Actualizar su precio con el de la planilla</label>
        </fieldset>
        <p class="dova-error-text" data-imp-error hidden></p>
        <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar>Cancelar</button><button class="dova-btn-primary" data-revisar>Revisar</button></div>
      </form>
      <div data-imp-resultado></div>
    </div>`);
    const caja = document.querySelector('.dova-imp');
    const form = caja.querySelector('[data-imp-form]');
    const err = caja.querySelector('[data-imp-error]');
    const out = caja.querySelector('[data-imp-resultado]');
    const cerrar = () => { const r = document.getElementById('modal-root'); if (r) r.innerHTML = ''; };
    const mostrarError = (m) => { err.textContent = m; err.hidden = false; };
    caja.querySelector('[data-cerrar]').addEventListener('click', cerrar);
    caja.querySelector('[data-plantilla]').addEventListener('click', async () => {
      try { await DOVA.descargarPdf('/tratamientos/importar/plantilla', 'DOVA-planilla-tratamientos.xlsx'); } catch (e) { toast('No se pudo descargar la planilla', 'error'); }
    });
    form.archivo.addEventListener('change', () => { archivo = form.archivo.files[0] || null; out.innerHTML = ''; err.hidden = true; });
    form.querySelectorAll('[name=existentes]').forEach((r) => r.addEventListener('change', () => { out.innerHTML = ''; }));
    const existentes = () => (form.querySelector('[name=existentes]:checked') || {}).value || 'saltar';

    const enviar = async (modo) => {
      const fd = new FormData();
      fd.append('modo', modo);
      fd.append('existentes', existentes());
      fd.append('archivo', archivo);
      return DOVA.postForm('/tratamientos/importar', fd);
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      if (!archivo) { mostrarError('Elegí un archivo'); return; }
      if (archivo.size > 5 * 1024 * 1024) { mostrarError('El archivo pesa más de 5 MB'); return; }
      const b = caja.querySelector('[data-revisar]'); b.disabled = true; b.textContent = 'Revisando…';
      try { mostrarRevision(await enviar('revisar')); } catch (ex) { mostrarError(ex.message); } finally { b.disabled = false; b.textContent = 'Revisar'; }
    });

    function mostrarRevision(r) {
      const actualiza = existentes() === 'actualizar';
      const cuantos = r.nuevos + (actualiza ? r.yaExisten : 0);
      out.innerHTML = `<div class="dova-imp-revision">
        <h4>Revisión del archivo</h4>
        <div class="dova-imp-cifras">
          <div><strong>${r.total}</strong><span>filas</span></div>
          <div><strong>${r.nuevos}</strong><span>tratamientos nuevos</span></div>
          <div><strong>${r.yaExisten}</strong><span>ya están en DOVA</span></div>
          <div class="${r.conErrores ? 'dova-imp-mal' : ''}"><strong>${r.conErrores}</strong><span>con errores (no se importan)</span></div>
        </div>
        <p class="dova-nota"><strong>Columnas reconocidas:</strong> ${r.columnas.map((c) => `${esc(c.columna)} → ${esc(c.etiqueta)}`).join(' · ')}${r.ignoradas.length ? `<br><strong>Se ignoran:</strong> ${r.ignoradas.map(esc).join(', ')}` : ''}</p>
        ${r.errores.length ? `<details open><summary>Filas con errores (${r.conErrores})</summary>${lista(r.errores, (x) => `<li>Fila ${x.fila}: ${x.errores.map(esc).join('; ')}</li>`)}</details>` : ''}
        ${actualiza && r.cambiosPrecio.length ? `<details open><summary>Cambios de precio (${r.cambiosPrecio.length})</summary>${lista(r.cambiosPrecio, (x) => `<li>${esc(x.nombre)}: ${fmtGs(x.antes)} → <strong>${fmtGs(x.despues)}</strong></li>`)}</details>` : ''}
        ${r.avisos.length ? `<details><summary>Avisos (${r.avisos.length})</summary>${lista(r.avisos, (x) => `<li>Fila ${x.fila}: ${x.avisos.map(esc).join('; ')}</li>`)}</details>` : ''}
        ${r.muestra.length ? `<h4>Así se van a cargar (primeros ${r.muestra.length})</h4>
          <div class="dova-imp-tabla"><table class="dova-tabla"><thead><tr><th>Fila</th><th>Tratamiento</th><th>Categoría</th><th>Precio</th><th>Duración</th><th></th></tr></thead><tbody>
          ${r.muestra.map((m) => `<tr><td>${m.fila}</td><td>${esc(m.nombre)}</td><td>${esc(m.categoria || '-')}</td><td>${fmtGs(m.precio)}</td><td>${m.duracion ? `${m.duracion} min` : '-'}</td><td>${m.existente ? '<span class="dova-nota">ya existe</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <div class="dova-modal-actions">
          ${cuantos ? `<button type="button" class="dova-btn-primary" data-importar>${actualiza && r.yaExisten ? `Importar ${r.nuevos} y actualizar ${r.yaExisten}` : `Importar ${r.nuevos} tratamiento${r.nuevos === 1 ? '' : 's'}`}</button>` : '<p class="dova-nota">No hay tratamientos para importar. Corregí la planilla o elegí «Actualizar su precio».</p>'}
        </div>
      </div>`;
      const bi = out.querySelector('[data-importar]');
      if (bi) bi.addEventListener('click', async () => {
        const texto = bi.textContent; bi.disabled = true; bi.textContent = 'Importando…';
        try {
          const x = await enviar('importar');
          out.innerHTML = `<div class="dova-imp-listo"><h4>Importación terminada</h4>
            <p>${x.creados} tratamiento${x.creados === 1 ? '' : 's'} nuevo${x.creados === 1 ? '' : 's'}${x.actualizados ? ` · ${x.actualizados} precio${x.actualizados === 1 ? '' : 's'} actualizado${x.actualizados === 1 ? '' : 's'}` : ''}${x.omitidos ? ` · ${x.omitidos} ya existían (sin cambios)` : ''}${x.conErrores ? ` · ${x.conErrores} con errores, no importados` : ''}.</p>
            <div class="dova-modal-actions"><button type="button" class="dova-btn-primary" data-listo>Listo</button></div></div>`;
          form.hidden = true;
          out.querySelector('[data-listo]').addEventListener('click', cerrar);
          toast('Tratamientos importados', 'ok');
          if (alTerminar) alTerminar();
        } catch (ex) { bi.disabled = false; bi.textContent = texto; toast(ex.message, 'error'); }
      });
      out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  window.DovaImportarTratamientos = { abrir };
}());
