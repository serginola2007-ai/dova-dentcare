/* Integraciones: claves para que otros sistemas usen la API de DOVA, y registro de lo que hizo cada una. */
const DovaIntegraciones = (() => {
  const X = DovaExt;
  const { esc, badge, toast, fmtFecha, fmtFechaHora } = X;

  function nueva(r, recargar) {
    const box = X.modal('Nueva clave', `<form class="dova-ext-modal-form"><div class="dova-ext-form-grid"><div class="dova-ext-campo dova-ext-campo-completo"><label for="in-nom">Qué sistema la va a usar *</label><input id="in-nom" maxlength="80" placeholder="Por ejemplo: Contabilidad"/></div>
      <div class="dova-ext-campo"><label for="in-ven">Vence el (opcional)</label><input id="in-ven" type="date" min="${X.hoy()}"/></div><div class="dova-ext-campo"><label for="in-min">Pedidos por minuto</label><input id="in-min" type="number" min="1" max="600" value="60"/></div></div>
      <fieldset class="dova-int-permisos"><legend>Qué puede hacer</legend>${Object.entries(r.permisos).map(([k, t]) => `<label><input type="checkbox" name="permiso" value="${k}"/> <span>${esc(t)}</span></label>`).join('')}</fieldset>
      <p class="dova-nota">Marcá solo lo que ese sistema necesita. Quien tenga la clave accede a esos datos sin usuario ni contraseña. Los datos clínicos no se comparten nunca por acá.</p><p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Crear clave</button></div></form>`);
    const f = box.querySelector('form'); const q = (s) => f.querySelector(s);
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const b = q('[type=submit]'); b.disabled = true; q('[data-error]').hidden = true;
      try { mostrar((await DOVA.post('/api-claves', { nombre: q('#in-nom').value.trim(), vence: q('#in-ven').value || undefined, porMinuto: Number(q('#in-min').value), permisos: [...f.querySelectorAll('[name=permiso]:checked')].map((c) => c.value) })).clave, recargar); } catch (er) { q('[data-error]').textContent = er.message; q('[data-error]').hidden = false; } finally { b.disabled = false; }
    });
  }
  // Se muestra una sola vez: en la base queda solo su huella.
  function mostrar(clave, recargar) {
    const box = X.modal('Guardá esta clave ahora', `<p>Es la única vez que se muestra. Si se pierde, se da de baja y se crea otra.</p><div class="dova-ext-campo"><label for="in-clave">Clave</label><input id="in-clave" readonly value="${esc(clave)}" autocomplete="off" spellcheck="false"/></div><p class="dova-nota">Pasala por un medio seguro, no por un grupo ni por correo.</p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-copiar>Copiar</button><button type="button" class="dova-btn-primary" data-cerrar-modal>Ya la guardé</button></div>`);
    recargar(); const i = box.querySelector('#in-clave'); i.focus(); i.select(); box.querySelector('[data-copiar]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(clave); toast('Copiada', 'ok'); } catch (_e) { i.focus(); i.select(); toast('Está seleccionada: copiala con Ctrl + C', 'info'); } });
  }
  async function claves(c) {
    const r = await DOVA.get('/api-claves'); const recargar = () => claves(c);
    c.innerHTML = `<p class="dova-nota">Para que otro sistema (contabilidad, página propia, central de llamadas) lea o cargue datos en DOVA. Cada uno usa su clave, con sus permisos, y se puede cortar en cualquier momento. <a class="dova-btn-link" href="/dova/api.html" target="_blank" rel="noopener">Documentación para quien programa</a></p>
      <div class="dova-ext-toolbar"><span></span><span class="dova-ext-toolbar-botones"><button type="button" class="dova-btn-primary" data-nueva>+ Nueva clave</button></span></div>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Sistema</th><th>Puede</th><th>Último uso</th><th>Últimos 30 días</th><th></th></tr></thead><tbody>${r.claves.map((k) => `<tr><td><strong>${esc(k.nombre)}</strong> ${k.vencida ? badge('Vencida', 'critica') : ''}<div class="dova-nota">dova_${esc(k.prefijo)}… · la creó ${esc(k.creadaPor || 'alguien que ya no está')} el ${fmtFecha(k.creadoEn)}${k.vence ? ` · vence el ${fmtFecha(k.vence)}` : ''}</div></td><td>${k.permisos.map((p) => esc(r.permisos[p] || p)).join('<br/>')}</td><td>${k.ultimoUso ? fmtFechaHora(k.ultimoUso) : 'Sin usar'}</td><td>${k.usos.toLocaleString('es-PY')} pedidos<div class="dova-nota">Hasta ${k.porMinuto} por minuto</div></td><td class="dova-ext-acciones"><button type="button" class="dova-btn-link" data-baja="${k.id}">Dar de baja</button></td></tr>`).join('') || '<tr><td colspan="5" class="dova-vacio">Ningún sistema conectado.</td></tr>'}</tbody></table></div>`;
    c.querySelector('[data-nueva]').addEventListener('click', () => nueva(r, recargar)); c.querySelectorAll('[data-baja]').forEach((b) => b.addEventListener('click', async () => { const k = r.claves.find((x) => x.id === Number(b.dataset.baja)); if (!await DovaTurnos.confirmar(`¿Dar de baja «${esc(k.nombre)}»?`, 'Ese sistema deja de acceder en el momento. No se puede volver atrás: habría que crear otra clave.', 'Dar de baja')) return; try { await DOVA.post(`/api-claves/${k.id}/baja`, {}); toast('Clave dada de baja', 'ok'); recargar(); } catch (e) { toast(e.message, 'error'); } }));
  }
  async function registro(c, errores = false, pagina = 1) {
    const r = await DOVA.get(`/api-claves/registro?pagina=${pagina}${errores ? '&errores=1' : ''}`); const pags = Math.max(1, Math.ceil(r.total / r.porPagina));
    c.innerHTML = `<p class="dova-nota">Qué pidió cada sistema en los últimos 90 días. No guarda los datos que viajaron.</p><div class="dova-ext-toolbar"><div><label for="in-ver">Ver</label> <select id="in-ver"><option value="">Todo</option><option value="1" ${errores ? 'selected' : ''}>Solo errores</option></select></div></div>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Cuándo</th><th>Sistema</th><th>Pedido</th><th>Resultado</th><th>Desde</th></tr></thead><tbody>${r.items.map((x) => `<tr><td>${fmtFechaHora(x.creadoEn)}</td><td>${esc(x.clave)}</td><td>${esc(x.metodo)} ${esc(x.ruta)}</td><td>${badge(String(x.estado), x.estado < 400 ? 'ok' : x.estado < 500 ? 'atencion' : 'critica')} <span class="dova-nota">${x.ms} ms</span></td><td>${esc(x.ip || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="dova-vacio">Todavía no hay pedidos.</td></tr>'}</tbody></table></div>
      ${pags > 1 ? `<div class="dova-ext-toolbar"><button type="button" class="dova-btn-secundario" data-pag="${pagina - 1}" ${pagina === 1 ? 'disabled' : ''}>Anterior</button><span class="dova-nota">Página ${pagina} de ${pags}</span><button type="button" class="dova-btn-secundario" data-pag="${pagina + 1}" ${pagina >= pags ? 'disabled' : ''}>Siguiente</button></div>` : ''}`;
    c.querySelector('#in-ver').addEventListener('change', (e) => registro(c, !!e.target.value)); c.querySelectorAll('[data-pag]').forEach((b) => b.addEventListener('click', () => registro(c, errores, Number(b.dataset.pag))));
  }
  function seccion(root) { root.innerHTML = '<h2 class="dova-view-title">Integraciones</h2><div data-subs></div>'; X.subPestanas(root.querySelector('[data-subs]'), [{ id: 'claves', texto: 'Sistemas conectados', render: (c) => claves(c) }, { id: 'registro', texto: 'Registro', render: (c) => registro(c) }]); }
  return { seccion };
})();
window.DovaIntegraciones = DovaIntegraciones;
DovaPantallas.registrar('integraciones', { permiso: 'api.manage', dibujar: (c) => DovaIntegraciones.seccion(c) });
