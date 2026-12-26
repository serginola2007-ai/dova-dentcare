/* Compromisos de pago: lo que el paciente quedó en pagar y cuándo.
   - seccion(cont): Finanzas → Compromisos de pago.
   - nuevo({ pacienteId, paciente, monto, alGuardar }): desde Quién debe, la ficha o la sección.
   - enFicha(cont, pacienteId): los del paciente, en su ficha → Pagos y presupuestos.
   El estado (cumplido, vencido…) lo calcula el servidor con los cobros. */
const DovaCompromisos = (() => {
  const X = DovaExt;
  const { esc, fmtFecha, fmtGs, puede, badge, toast } = X;
  const ESTADO = { vigente: ['Vigente', 'info'], cumplido: ['Cumplido', 'ok'], tarde: ['Pagó tarde', 'atencion'], parcial: ['Pagó una parte', 'critica'], incumplido: ['No cumplió', 'critica'], cancelado: ['Cancelado', 'atencion'] };
  const maneja = () => puede('cobranza.manage', 'pagos.create');

  function nuevo({ pacienteId = null, paciente = '', monto = '', alGuardar } = {}) {
    const box = X.modal(`Compromiso de pago${paciente ? ` — ${paciente}` : ''}`, `<form class="dova-ext-modal-form"><div class="dova-ext-form-grid">
      ${pacienteId ? '' : DovaTurnos.campoPacienteHtml('pacienteId')}
      <div class="dova-ext-campo"><label for="cmp-monto">Monto que va a pagar (Gs.) *</label><input id="cmp-monto" name="monto" type="number" min="1" step="1" data-monto required value="${monto ? Math.round(monto) : ''}"/></div>
      <div class="dova-ext-campo"><label for="cmp-fecha">Fecha acordada *</label><input id="cmp-fecha" name="fecha" type="date" required min="${X.hoy()}" value="${X.sumarDias(X.hoy(), 7)}"/></div>
      <div class="dova-ext-campo dova-ext-campo-completo"><label for="cmp-nota">Nota</label><input id="cmp-nota" name="nota" maxlength="300" placeholder="Ej.: cobra el 5, pasa por la clínica"/></div></div>
      <p class="dova-nota">Hasta esa fecha no se le mandan avisos automáticos de cobro. Si vence sin cumplirse, te avisamos.</p>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Guardar</button></div></form>`);
    const f = box.querySelector('form'); let pid = pacienteId; let reemplazar = false;
    if (!pacienteId) DovaTurnos.activarBuscadorPaciente(f, (id) => { pid = id; reemplazar = false; f.querySelector('[type=submit]').textContent = 'Guardar'; });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const err = f.querySelector('[data-error]'); err.hidden = true;
      try {
        if (!pid) throw new Error('Elegí el paciente');
        await DOVA.post('/cobranza/compromisos', { pacienteId: Number(pid), monto: Number(f.monto.value), fecha: f.fecha.value, nota: f.nota.value.trim() || undefined, reemplazar });
        X.cerrarModal(); toast('Compromiso guardado', 'ok'); if (alGuardar) alGuardar();
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false;
        if (ex.codigo === 'COMPROMISO_VIGENTE') { reemplazar = true; err.textContent += ' Si cambió lo acordado, tocá «Reemplazar».'; f.querySelector('[type=submit]').textContent = 'Reemplazar'; }
      }
    });
  }
  const cancelar = (id, recargar) => X.modalForm('Cancelar el compromiso', [{ k: 'motivo', label: 'Motivo', req: true, max: 200, ancho: 'completo' }], {}, async (d) => { await DOVA.post(`/cobranza/compromisos/${id}/cancelar`, d); toast('Compromiso cancelado', 'ok'); recargar(); }, { textoBoton: 'Cancelar el compromiso' });

  function tabla(items, conPaciente) {
    return `<div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr>${conPaciente ? '<th>Paciente</th>' : ''}<th>Fecha acordada</th><th>Monto</th><th>Cobrado</th><th>Estado</th><th>Responsable</th><th></th></tr></thead><tbody>
      ${items.map((x) => `<tr>${conPaciente ? `<td>${DovaSeccionBase.linkPac(x.pacienteId, x.paciente, '')}</td>` : ''}<td>${fmtFecha(x.fecha)}${x.nota ? `<div class="dova-nota">${esc(x.nota)}</div>` : ''}</td><td>${fmtGs(x.monto)}</td><td>${x.cobrado ? fmtGs(x.cobrado) : '-'}</td>
        <td>${badge(...ESTADO[x.estado])}${x.motivo ? `<div class="dova-nota">${esc(x.motivo)}</div>` : ''}</td><td>${esc(x.responsable || '-')}</td>
        <td class="dova-ext-acciones">${x.whatsapp ? `<button type="button" class="dova-btn-link dova-link-wa" data-cmp-wa="${esc(x.whatsapp)}">WhatsApp</button>` : ''}${maneja() && ['vigente', 'parcial', 'incumplido'].includes(x.estado) ? `<button type="button" class="dova-btn-link" data-cmp-nuevo="${x.id}">Nueva fecha</button><button type="button" class="dova-btn-link dova-ext-peligro" data-cmp-cancelar="${x.id}">Cancelar</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="${conPaciente ? 7 : 6}" class="dova-vacio">No hay compromisos de pago.</td></tr>`}</tbody></table></div>`;
  }
  function activar(cont, items, recargar) {
    cont.querySelectorAll('[data-cmp-wa]').forEach((b) => b.addEventListener('click', () => window.open(b.dataset.cmpWa, '_blank', 'noopener')));
    cont.querySelectorAll('[data-cmp-cancelar]').forEach((b) => b.addEventListener('click', () => cancelar(b.dataset.cmpCancelar, recargar)));
    cont.querySelectorAll('[data-cmp-nuevo]').forEach((b) => b.addEventListener('click', () => { const x = items.find((i) => String(i.id) === b.dataset.cmpNuevo); nuevo({ pacienteId: x.pacienteId, paciente: x.paciente, monto: x.falta, alGuardar: recargar }); }));
  }

  async function seccion(c, estado = 'abiertos') {
    const r = await DOVA.get(`/cobranza/compromisos${estado ? `?estado=${estado}` : ''}`); const t = r.resumen; const recargar = () => seccion(c, estado);
    c.innerHTML = `<div class="dova-ext-kpis">${DovaSeccionBase.kpi(fmtGs(t.esperado), `Prometido y por cobrar (${t.vigentes})`)}${DovaSeccionBase.kpi(t.vencidos, 'Vencidos sin cumplir', { alerta: t.vencidos > 0 })}${DovaSeccionBase.kpi(t.cumplimiento === null ? '-' : `${DovaAyudantes.fmtPct(t.cumplimiento)}`, 'Cumplieron a tiempo (90 días)')}</div>
      <div class="dova-ext-toolbar"><div><label for="cmp-ver">Ver</label> <select id="cmp-ver">${[['abiertos', 'Vigentes y vencidos'], ['', 'Todos'], ...Object.entries(ESTADO).map(([k, v]) => [k, v[0]])].map(([k, v]) => `<option value="${k}" ${k === estado ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <span class="dova-ext-toolbar-botones">${maneja() ? '<button type="button" class="dova-btn-primary" data-cmp-alta>+ Nuevo compromiso</button>' : ''}</span></div>${tabla(r.items, true)}`;
    c.querySelector('#cmp-ver').addEventListener('change', (e) => seccion(c, e.target.value));
    const b = c.querySelector('[data-cmp-alta]'); if (b) b.addEventListener('click', () => nuevo({ alGuardar: recargar }));
    activar(c, r.items, recargar); X.vivo(c, ['pagos'], recargar);
  }
  async function enFicha(c, pid) {
    const r = await DOVA.get(`/cobranza/compromisos?pacienteId=${Number(pid)}`); const recargar = () => enFicha(c, pid);
    c.innerHTML = `<div class="dova-toolbar"><h3 class="dova-section-title" style="margin:0">Compromisos de pago</h3>${maneja() ? '<button type="button" class="dova-btn-primary" data-cmp-alta>+ Nuevo compromiso</button>' : ''}</div>${tabla(r.items, false)}`;
    const b = c.querySelector('[data-cmp-alta]'); if (b) b.addEventListener('click', () => nuevo({ pacienteId: pid, alGuardar: recargar })); activar(c, r.items, recargar);
  }
  return { seccion, nuevo, enFicha };
})();
window.DovaCompromisos = DovaCompromisos;
