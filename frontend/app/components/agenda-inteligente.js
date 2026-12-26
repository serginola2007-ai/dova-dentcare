/* Agenda → Llenar y confirmar, y «Sugerir horarios» del turno nuevo.
   Todo son propuestas: el turno lo da, lo confirma o lo cambia siempre una persona. */
const DovaAgendaInteligente = (() => {
  const X = DovaExt;
  const { esc, puede, badge, toast } = X;
  const dia = (f) => { const t = new Date(`${f}T12:00:00Z`).toLocaleDateString('es-PY', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); return f === X.hoy() ? 'Hoy' : f === X.sumarDias(X.hoy(), 1) ? `Mañana, ${t}` : t.charAt(0).toUpperCase() + t.slice(1); };

  // Botón en el formulario de turno: propone horarios según lo ya elegido y, al tocar uno, lo carga.
  function enFormulario(form) {
    const hora = form.querySelector('[name="horaInicio"]'); if (!hora) return; const v = (k) => (form.querySelector(`[name="${k}"]`) || {}).value || '';
    const caja = document.createElement('div'); caja.className = 'dova-sug';
    caja.innerHTML = '<div class="dova-sug-cab"><button type="button" class="dova-btn-secundario" data-sug>Sugerir horarios</button><label class="dova-solo-lector" for="sug-momento">Momento del día</label><select id="sug-momento" data-momento><option value="">A cualquier hora</option><option value="manana">A la mañana</option><option value="tarde">A la tarde</option></select></div><div data-res aria-live="polite"></div>';
    const grilla = form.querySelector('.dova-ext-form-grid') || form; grilla.insertAdjacentElement('beforebegin', caja); const res = caja.querySelector('[data-res]');
    const buscar = async () => {
      res.innerHTML = '<p class="dova-nota">Buscando…</p>'; const q = new URLSearchParams(); const pac = (form.querySelector('[data-pac-id]') || {}).value;
      // Con «Nuevo turno» rápido el odontólogo sale de la hora elegida: ahí no se usa como filtro.
      if (v('odontologoId') && !form.classList.contains('dova-turno-rapido')) q.set('odontologoId', v('odontologoId')); if (v('tratamientoId')) q.set('tratamientoId', v('tratamientoId')); if (v('duracionMinutos')) q.set('duracion', v('duracionMinutos')); if (pac) q.set('pacienteId', pac); if (v('fecha') > X.hoy()) q.set('desde', v('fecha')); const m = caja.querySelector('[data-momento]').value; if (m) q.set('momento', m);
      let r; try { r = await DOVA.get(`/agenda/sugerir?${q}`); } catch (e) { res.innerHTML = `<p class="dova-error-text">${esc(e.message)}</p>`; return; }
      res.innerHTML = r.sugerencias.length ? `<div class="dova-sug-lista">${r.sugerencias.map((s, i) => `<button type="button" data-i="${i}"><strong>${esc(dia(s.fecha))}, ${esc(s.hora)}</strong><span>${esc(s.odontologo)}</span><small>${esc(s.motivo)}</small></button>`).join('')}</div>` : `<p class="dova-nota">${esc(r.motivo)}</p>`;
      res.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
        const s = r.sugerencias[Number(b.dataset.i)]; const sel = form.querySelector('[name="odontologoId"]'); if (![...sel.options].some((o) => o.value === String(s.odontologoId))) sel.add(new Option(s.odontologo, s.odontologoId)); sel.disabled = false; sel.value = String(s.odontologoId);
        form.querySelector('[name="fecha"]').value = s.fecha; hora.value = s.hora; res.querySelectorAll('[data-i]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); hora.dispatchEvent(new Event('change', { bubbles: true }));
      }));
    };
    caja.querySelector('[data-sug]').addEventListener('click', buscar); caja.querySelector('[data-momento]').addEventListener('change', buscar);
  }

  async function seccion(c, navegar, dias = 3) {
    const [r, h] = await Promise.all([DOVA.get(`/agenda/riesgo?dias=${dias}`), DOVA.get(`/agenda/huecos?dias=${dias}`)]); const recargar = () => seccion(c, navegar, dias); const k = r.comprobacion;
    const horas = Math.round(h.minutosLibres / 60);
    c.innerHTML = `<div class="dova-ext-toolbar"><div><label for="ai-dias">Próximos</label> <select id="ai-dias">${[1, 3, 7, 14].map((d) => `<option value="${d}" ${d === dias ? 'selected' : ''}>${d === 1 ? 'Solo hoy' : `${d} días`}</option>`).join('')}</select></div><span class="dova-ext-toolbar-botones">${puede('clinica.config.manage', 'agenda.config') ? '<button type="button" class="dova-btn-secundario" data-aj>Ajustar criterios</button>' : ''}</span></div>
      <h3 class="dova-section-title">Conviene llamar para confirmar (${r.turnos.length} de ${r.revisados})</h3>
      <p class="dova-nota">${k.alcanza ? (k.faltaronMarcados > k.faltaronResto ? `En los últimos 90 días faltó el ${DovaAyudantes.fmtPct(k.faltaronMarcados)} de los turnos con estas señales y el ${DovaAyudantes.fmtPct(k.faltaronResto)} del resto.` : `En los últimos 90 días estas señales no anticiparon las faltas en tu clínica (${DovaAyudantes.fmtPct(k.faltaronMarcados)} contra ${DovaAyudantes.fmtPct(k.faltaronResto)}): conviene ajustar los criterios.`) : 'Todavía hay pocos turnos para comprobar si estas señales aciertan en tu clínica.'} Es solo un aviso: ningún turno se cancela solo.</p>
      ${r.turnos.length ? `<div class="dova-ext-tabla-wrap"><table class="dova-tabla" data-riesgo><thead><tr><th>Turno</th><th>Paciente</th><th>Odontólogo</th><th>Riesgo</th><th>Por qué</th><th></th></tr></thead><tbody>${r.turnos.map((t) => `<tr><td>${esc(dia(t.fecha))}<br><strong>${esc(t.hora)}</strong></td><td><button type="button" class="dova-btn-link" data-ficha="${t.pacienteId}">${esc(t.paciente)}</button><div class="dova-nota">${esc(t.telefono || 'Sin teléfono')}</div></td><td>${esc(t.odontologo)}</td><td>${badge(t.nivel === 'alto' ? 'Alto' : 'Medio', t.nivel === 'alto' ? 'critica' : 'atencion')}</td><td class="dova-nota">${t.razones.map((x) => esc(x.texto)).join('<br>')}</td>
        <td class="dova-ext-acciones">${t.telefono ? `<a class="dova-btn-link" href="tel:${esc(String(t.telefono).replace(/[^\d+]/g, ''))}">Llamar</a>` : ''}<button type="button" class="dova-btn-link dova-link-wa" data-wa="${t.id}">WhatsApp</button>${t.confirmacion !== 'confirmado' ? `<button type="button" class="dova-btn-link" data-conf="${t.id}">Confirmó</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="dova-vacio">Ningún turno con señales de falta.</p>'}
      <h3 class="dova-section-title">Huecos para llenar (${h.huecos.length}${horas ? `, unas ${horas} horas` : ''})</h3>
      ${h.huecos.length ? `<div class="dova-ext-tabla-wrap"><table class="dova-tabla" data-huecos><thead><tr><th>Cuándo</th><th>Odontólogo</th><th>A quién ofrecérselo</th><th></th></tr></thead><tbody>${h.huecos.map((x, i) => `<tr><td>${esc(dia(x.fecha))}<br><strong>${esc(x.desde)} a ${esc(x.hasta)}</strong></td><td>${esc(x.odontologo)}</td><td>${x.candidatos.map((p, j) => `<div class="dova-hueco-c"><span><strong>${esc(p.paciente)}</strong> ${badge(p.por, p.por === 'Lista de espera' ? 'ok' : 'info')}<br><span class="dova-nota">${esc([p.tratamiento, `${p.duracion} min`, p.telefono, p.preferencia && `prefiere ${p.preferencia}`].filter(Boolean).join(' · '))}</span></span>${puede('agenda.create') ? `<button type="button" class="dova-btn-link" data-dar="${i}:${j}">Dar turno</button>` : ''}</div>`).join('') || '<span class="dova-nota">Nadie en espera que entre en este hueco.</span>'}</td><td>${puede('agenda.create') ? `<button type="button" class="dova-btn-link" data-dar="${i}">Otro paciente</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<p class="dova-vacio">No hay huecos de ${h.huecoMinimo} minutos o más.</p>`}`;
    c.querySelector('#ai-dias').addEventListener('change', (e) => seccion(c, navegar, Number(e.target.value))); const aj = c.querySelector('[data-aj]'); if (aj) aj.addEventListener('click', () => ajustar(recargar));
    c.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.ficha) navegar('paciente', b.dataset.ficha);
      if (b.dataset.conf) { b.disabled = true; try { await DOVA.post(`/operaciones/confirmacion/${b.dataset.conf}`, { confirmacion: 'confirmado' }); toast('Turno confirmado', 'ok'); recargar(); } catch (ex) { toast(ex.message, 'error'); b.disabled = false; } }
      if (b.dataset.wa) { const w = window.open('', '_blank'); try { const x = await DOVA.post(`/recordatorios/turnos/${b.dataset.wa}/enlace`, {}); if (w) { w.opener = null; w.location.href = x.url; } else window.location.href = x.url; } catch (ex) { if (w) w.close(); toast(ex.message, 'error'); } }
      if (b.dataset.dar) { const [i, j] = b.dataset.dar.split(':'); const x = h.huecos[Number(i)]; const p = j === undefined ? null : x.candidatos[Number(j)]; DovaTurnos.modalTurno({ fijo: { fecha: x.fecha, hora: x.desde, odontologoId: x.odontologoId, ...(p ? { pacienteId: p.pacienteId, pacienteNombre: p.paciente, tratamientoId: p.tratamientoId, duracion: p.duracion } : {}) }, alGuardar: recargar }); }
    };
    X.vivo(c, ['turnos', 'lista_espera'], recargar);
  }
  async function ajustar(alGuardar) {
    const a = await DOVA.get('/agenda/inteligente/ajustes'); const claves = Object.keys(a.pesos); const num = (k, label, ayuda) => ({ k, label, tipo: 'numero', req: true, min: 0, paso: '1', ayuda });
    X.modalForm('Ajustar criterios', [num('margen', 'Minutos entre un paciente y otro', 'Para ordenar y preparar. Solo lo usan las sugerencias.'), num('huecoMinimo', 'Hueco mínimo para ofrecer (minutos)'), num('medio', 'Riesgo medio desde (puntos)'), num('alto', 'Riesgo alto desde (puntos)'), ...claves.map((k) => num(`p_${k}`, `Puntos: ${a.nombres[k].toLowerCase()}`))],
      { margen: a.margen, huecoMinimo: a.huecoMinimo, medio: a.medio, alto: a.alto, ...Object.fromEntries(claves.map((k) => [`p_${k}`, a.pesos[k]])) },
      async (d) => { await DOVA.put('/agenda/inteligente/ajustes', { margen: Number(d.margen), huecoMinimo: Number(d.huecoMinimo), medio: Number(d.medio), alto: Number(d.alto), pesos: Object.fromEntries(claves.map((k) => [k, Number(d[`p_${k}`])])) }); toast('Criterios guardados', 'ok'); alGuardar(); }, { editando: true, extraHtml: '<p class="dova-nota">Cada señal suma sus puntos (0 = no se usa). La pantalla compara el resultado con lo que pasó en los últimos 90 días.</p>' });
  }
  return { seccion, enFormulario };
})();
window.DovaAgendaInteligente = DovaAgendaInteligente;
