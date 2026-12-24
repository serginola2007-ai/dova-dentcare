/* DOVA — Ayuda técnica (Administración → Ayuda técnica): pedidos de ayuda y su estado. */
const DovaAyudaTecnica = (() => {
  const { esc, toast, manejarError, abrirModal } = DovaAyudantes;

  // ---------------- HELPDESK ----------------
  async function vistaHelpdesk() {
    const tickets = await manejarError(() => DOVA.get('/helpdesk'));
    return `
      <h2 class="dova-view-title">Ayuda técnica</h2>
      <div class="dova-toolbar">
        <button id="btn-nuevo-ticket" class="dova-btn-primary">+ Pedir ayuda</button>
      </div>
      <table class="dova-tabla">
        <thead><tr><th>Título</th><th>Categoría</th><th>Quién lo pidió</th><th>Atiende</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          ${tickets.map((t) => `<tr><td>${esc(t.titulo)}</td><td>${esc(DovaExt.etiqueta(t.categoria || ''))}</td><td>${esc(t.creador_nombre || '')}</td><td>${esc(t.asignado_nombre || '-')}</td><td>${esc(DovaExt.etiqueta(t.estado || ''))}</td><td><button type="button" class="dova-btn-link" data-ver-pedido="${t.id}">Ver</button></td></tr>`).join('') || '<tr><td colspan="6">No hay pedidos de ayuda.</td></tr>'}
        </tbody>
      </table>
      <div id="modal-root"></div>
    `;
  }

  // Detalle de un pedido: qué pasó, respuestas y, para quien da soporte, tomarlo y cambiar su estado.
  const ESTADOS = [['nuevo', 'Nuevo'], ['abierto', 'Abierto'], ['en_espera', 'En espera'], ['resuelto', 'Resuelto']];
  async function verPedido(id, recargar) {
    let t;
    try { t = await DOVA.get(`/helpdesk/${Number(id)}`); } catch (e) { toast(e.message, 'error'); return; }
    const yo = DOVA.usuarioActual() || {};
    const puede = (...p) => p.some((x) => DOVA.tienePermiso(x));
    const cambiaEstado = puede('helpdesk.resolve', 'helpdesk.reply');
    abrirModal(`
      <h3>${esc(t.titulo)}</h3>
      <p class="dova-nota">${esc(DovaExt.etiqueta(t.categoria || ''))} · Lo pidió ${esc(t.creador_nombre || '')} · ${esc(DovaExt.fmtFechaHora(t.creado_en))} · ${t.asignado_nombre ? `Lo atiende ${esc(t.asignado_nombre)}` : 'Todavía nadie lo tomó'}</p>
      <p style="white-space:pre-wrap">${esc(t.descripcion)}</p>
      <ul class="dova-lista-simple" id="hd-mensajes">${(t.mensajes || []).map((m) => `<li><strong>${esc(m.usuario_nombre || '')}</strong> <span class="dova-nota">${esc(DovaExt.fmtFechaHora(m.creado_en))}</span><br><span style="white-space:pre-wrap">${esc(m.contenido)}</span></li>`).join('') || '<li class="dova-nota">Todavía no hay respuestas.</li>'}</ul>
      <form id="form-responder">
        <label for="hd-respuesta">Respuesta</label><textarea id="hd-respuesta" rows="3" maxlength="2000"></textarea>
        ${cambiaEstado ? `<label for="hd-estado">Estado</label><select id="hd-estado">${ESTADOS.map(([v, n]) => `<option value="${v}" ${v === t.estado ? 'selected' : ''}>${n}</option>`).join('')}</select>` : ''}
        <div class="dova-modal-actions">
          <button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button>
          ${puede('helpdesk.assign') && Number(t.asignado_id) !== Number(yo.id) ? '<button type="button" class="dova-btn-secundario" id="hd-tomar">Lo atiendo yo</button>' : ''}
          <button type="submit" class="dova-btn-primary">Guardar</button>
        </div>
      </form>`);
    const hacer = async (fn) => {
      try { await fn(); } catch (e) { toast(e.message, 'error'); return; }
      await recargar();
      verPedido(id, recargar);
    };
    const tomar = document.getElementById('hd-tomar');
    if (tomar) tomar.addEventListener('click', () => hacer(() => DOVA.patch(`/helpdesk/${t.id}/asignar`, { asignadoId: yo.id })));
    document.getElementById('form-responder').addEventListener('submit', (e) => {
      e.preventDefault();
      const texto = document.getElementById('hd-respuesta').value.trim();
      const sel = document.getElementById('hd-estado');
      const cambia = sel && sel.value !== t.estado;
      if (!texto && !cambia) { toast('Escribí una respuesta o cambiá el estado.', 'error'); return; }
      hacer(async () => {
        if (texto) await DOVA.post(`/helpdesk/${t.id}/mensajes`, { contenido: texto });
        if (cambia) await DOVA.patch(`/helpdesk/${t.id}/estado`, { estado: sel.value, resolucion: sel.value === 'resuelto' ? texto || undefined : undefined });
        toast('Pedido actualizado', 'ok');
      });
    });
  }

  function initHelpdesk(recargar, pedidoId) {
    document.querySelectorAll('[data-ver-pedido]').forEach((b) => b.addEventListener('click', () => verPedido(b.dataset.verPedido, recargar)));
    if (pedidoId) verPedido(pedidoId, recargar);
    document.getElementById('btn-nuevo-ticket').addEventListener('click', () => {
      abrirModal(`
        <h3>Pedir ayuda técnica</h3>
        <form id="form-nuevo-ticket">
          <label>Título</label><input required id="nt-titulo" />
          <label>Categoría</label>
          <select id="nt-categoria">
            <option value="error">Error</option>
            <option value="mejora">Pedido de nueva función</option>
            <option value="otro">Otro</option>
          </select>
          <label>Descripción</label><textarea required id="nt-descripcion" rows="4"></textarea>
          <div class="dova-modal-actions">
            <button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button>
            <button type="submit" class="dova-btn-primary">Enviar pedido</button>
          </div>
        </form>
      `);
      document.getElementById('form-nuevo-ticket').addEventListener('submit', async (e) => {
        e.preventDefault();
        await manejarError(() => DOVA.post('/helpdesk', {
          titulo: document.getElementById('nt-titulo').value,
          categoria: document.getElementById('nt-categoria').value,
          descripcion: document.getElementById('nt-descripcion').value,
        }));
        toast('Pedido de ayuda enviado', 'ok');
        location.reload();
      });
    });
  }

  return { vistaHelpdesk, initHelpdesk };
})();
window.DovaAyudaTecnica = DovaAyudaTecnica;
