/* Seguimiento → Cómo siguen los pacientes, y lo mismo en la ficha.
   Lo que hay que mirar va primero; las reglas que lo separan las pone el servidor y se muestran. */
const DovaPostratamiento = (() => {
  const X = DovaExt;
  const { esc, fmtFecha, puede, badge, toast } = X;
  const NIVEL = { urgente: ['Llamar ya', 'critica'], atencion: ['Para mirar', 'atencion'], bien: ['Bien', 'ok'] };
  const ESTADO = { sin_respuesta: 'No respondió', previsto: 'Previsto', no_enviado: 'No se le preguntó', para_enviar: 'Para enviar hoy' };

  function controlHtml(k) {
    const u = k.respuestas[k.respuestas.length - 1];
    return `<li class="dova-post-control"><div><strong>Día ${k.dia}</strong> <span class="dova-nota">${fmtFecha(k.fecha)}</span> ${u ? badge(...NIVEL[k.nivel]) : `<span class="dova-nota">${ESTADO[k.estado]}</span>`}</div>
      ${u ? `<p>${esc(u.texto)}</p>${k.respuestas.length > 1 ? `<details><summary>Respondió ${k.respuestas.length} veces</summary>${k.respuestas.slice(0, -1).map((r) => `<p class="dova-nota">${X.fmtFechaHora(r.en)}: ${esc(r.texto)}</p>`).join('')}</details>` : ''}` : ''}
      ${k.vistoEn ? `<p class="dova-nota">${esc(k.vistoPor || 'DOVA')}, ${X.fmtFechaHora(k.vistoEn)}: ${esc(k.nota)}</p>` : ''}
      <div class="dova-ext-acciones">${u && !k.vistoEn && k.nivel !== 'bien' ? `<button type="button" class="dova-btn-link" data-post-atender="${k.id}">Anotar qué se hizo</button>` : ''}${k.enviable ? `<button type="button" class="dova-btn-link dova-link-wa" data-post-enviar="${k.id}">Preguntar por WhatsApp</button>` : ''}</div></li>`;
  }
  const caso = (s, conPaciente) => `<section class="dova-post-caso"><div class="dova-toolbar"><div>${conPaciente ? `${DovaSeccionBase.linkPac(s.pacienteId, s.paciente, '')} · ` : ''}<strong>${esc(s.tratamiento)}</strong> <span class="dova-nota">${fmtFecha(s.inicio)}${s.odontologo ? ` · ${esc(s.odontologo)}` : ''}</span></div>
      ${s.cerradoEn ? `<span class="dova-nota">Cerrado el ${fmtFecha(s.cerradoEn)}${s.cierre ? `: ${esc(s.cierre)}` : ''}</span>` : `<span class="dova-ext-toolbar-botones">${conPaciente && s.telefono ? `<a class="dova-btn-link" href="tel:${esc(String(s.telefono).replace(/[^\d+]/g, ''))}">Llamar</a>` : ''}<button type="button" class="dova-btn-link" data-post-cerrar="${s.id}">Cerrar</button></span>`}</div><ul>${s.controles.map(controlHtml).join('')}</ul></section>`;
  function activar(c, recargar) {
    const uno = (sel, fn) => c.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
    uno('[data-post-atender]', (b) => X.modalForm('Anotar qué se hizo', [{ k: 'nota', label: 'Qué se hizo', req: true, max: 500, tipo: 'textarea', ancho: 'completo', ayuda: 'Ej.: Lo llamé, viene mañana a las 9.' }], {}, async (d) => { await DOVA.post(`/postratamiento/controles/${b.dataset.postAtender}/atender`, d); toast('Anotado', 'ok'); recargar(); }));
    uno('[data-post-cerrar]', (b) => X.modalForm('Cerrar el seguimiento', [{ k: 'cierre', label: 'Cómo terminó', req: true, max: 500, tipo: 'textarea', ancho: 'completo', ayuda: 'Ej.: Buena cicatrización, sin molestias.' }], {}, async (d) => { await DOVA.post(`/postratamiento/${b.dataset.postCerrar}/cerrar`, d); toast('Seguimiento cerrado', 'ok'); recargar(); }, { textoBoton: 'Cerrar seguimiento' }));
    uno('[data-post-enviar]', async (b) => {
      const w = window.open('', '_blank'); // antes del pedido: si no, el navegador la bloquea
      try { const r = await DOVA.post(`/postratamiento/controles/${b.dataset.postEnviar}/enviar`, {}); if (w) { w.opener = null; w.location.href = r.url; } else window.location.href = r.url; recargar(); } catch (e) { if (w) w.close(); toast(e.message, 'error'); }
    });
  }

  async function seccion(c, ver = 'abiertos') {
    const r = await DOVA.get(`/postratamiento${ver === 'cerrados' ? '?ver=cerrados' : ''}`); const t = r.resumen; const recargar = () => seccion(c, ver);
    c.innerHTML = `<div class="dova-ext-kpis">${DovaSeccionBase.kpi(t.paraMirar, 'Respuestas para mirar', { alerta: t.paraMirar > 0, sub: t.urgentes ? `${t.urgentes} para llamar ya` : '' })}${DovaSeccionBase.kpi(t.paraEnviar, 'Para preguntar hoy')}${DovaSeccionBase.kpi(t.abiertos, 'Seguimientos abiertos')}</div>
      <div class="dova-ext-toolbar"><div><label for="post-ver">Ver</label> <select id="post-ver"><option value="abiertos">Abiertos</option><option value="cerrados" ${ver === 'cerrados' ? 'selected' : ''}>Cerrados (90 días)</option></select></div>
        <span class="dova-ext-toolbar-botones">${puede('tratamientos.manage') ? '<button type="button" class="dova-btn-secundario" data-post-sug>Usar los días sugeridos</button>' : ''}</span></div>
      <p class="dova-nota">${r.tratamientos ? `${r.tratamientos} tratamiento${r.tratamientos === 1 ? ' tiene' : 's tienen'} días para preguntar.` : 'Todavía ningún tratamiento tiene días para preguntar.'} ${r.automatico ? 'Las preguntas salen solas por WhatsApp.' : 'Las preguntas se mandan con un toque desde tu WhatsApp.'}</p>
      <details class="dova-post-reglas"><summary>Cómo se separa lo que hay que mirar</summary>${r.reglas.map(([k, x]) => `<p>${badge(...NIVEL[k])} ${esc(x)}</p>`).join('')}<p class="dova-nota">Es una ayuda para ordenar los llamados. No reemplaza el criterio del profesional.</p></details>
      <div data-lista></div>`;
    const l = c.querySelector('[data-lista]'); let n = 0;
    const mas = () => { const tanda = r.items.slice(n, n + 50); l.insertAdjacentHTML('beforeend', `<div data-tanda="${n}">${tanda.map((s) => caso(s, true)).join('')}</div>`); activar(l.querySelector(`[data-tanda="${n}"]`), recargar); n += 50; if (n < r.items.length) { l.insertAdjacentHTML('beforeend', `<button type="button" class="dova-btn-secundario" data-mas>Mostrar más (${r.items.length - n})</button>`); l.querySelector('[data-mas]').addEventListener('click', (e) => { e.target.remove(); mas(); }); } };
    if (r.items.length) mas(); else l.innerHTML = `<div class="dova-vacio"><p>${ver === 'cerrados' ? 'No hay seguimientos cerrados.' : r.tratamientos ? 'No hay seguimientos abiertos. Se abren solos al marcar «Atendido» un tratamiento con días cargados.' : 'Cargá los días en Catálogo → Tratamientos → editar, o usá los sugeridos.'}</p></div>`;
    c.querySelector('#post-ver').addEventListener('change', (e) => seccion(c, e.target.value));
    const sg = c.querySelector('[data-post-sug]');
    if (sg) sg.addEventListener('click', async () => { try { const x = await DOVA.post('/postratamiento/sugeridos', {}); X.olvidarCatalogo('tratamientos'); toast(x.completados.length ? `Se completaron ${x.completados.length}: ${x.completados.slice(0, 4).map((y) => y.nombre).join(', ')}${x.completados.length > 4 ? '…' : ''}` : 'No quedó ninguno para completar: solo se sugieren días en cirugías, extracciones, implantes y conductos.', 'ok'); recargar(); } catch (e) { toast(e.message, 'error'); } });
    X.vivo(c, ['postratamiento_controles'], recargar);
  }
  async function enFicha(c, pid) {
    let r; try { r = await DOVA.get(`/postratamiento?pacienteId=${Number(pid)}`); } catch (_e) { return; }
    if (!r.items.length) return;
    c.innerHTML = `<h3 class="dova-section-title">Cómo siguió después de cada tratamiento</h3>${r.items.map((s) => caso(s, false)).join('')}`; activar(c, () => enFicha(c, pid));
  }
  return { seccion, enFicha };
})();
window.DovaPostratamiento = DovaPostratamiento;
