/* Dictado en la consulta. Tres pasos: decir (o escribir) → DOVA lo reparte en los campos → el profesional corrige y lo suma.
   - Repartir es una regla fija, en este equipo y sin IA: cada campo se nombra y lo que sigue va ahí, tal cual. No resume,
     no completa y no deduce nada: lo que no se entiende queda «sin ubicar» y lo que falta se avisa.
   - La voz a texto la hace el navegador. Según lo que autorizó la clínica (Configuración → Dictado): apagado; solo con el
     reconocimiento instalado en este equipo; o con el servicio de voz del navegador, que manda el audio a su fabricante.
     Si se eligió «este equipo» y no está disponible, NO se usa el servicio externo en su lugar.
   - El audio no se guarda ni pasa por DOVA. El texto tampoco, hasta que el profesional lo suma a la consulta. */
const DovaDictado = (() => {
  const X = DovaExt;
  const { esc, toast, puede, fmtFechaHora } = X;
  const IDIOMAS = ['es-ES', 'es-US', 'es-MX'];
  const NOMBRES = {
    motivoConsulta: ['motivo de consulta', 'motivo de la consulta', 'motivo'], anamnesis: ['anamnesis', 'cuenta que', 'refiere'], diagnostico: ['diagnostico'], piezas: ['piezas tratadas', 'pieza tratada'],
    procedimiento: ['procedimientos realizados', 'procedimiento realizado', 'procedimientos', 'procedimiento', 'tratamiento realizado', 'se realiza', 'se realizo'], evolucion: ['evolucion'], observaciones: ['observaciones', 'observacion'],
    indicaciones: ['indicaciones al paciente', 'indicaciones', 'indicacion'], medicacion: ['medicacion indicada', 'medicacion', 'medicamentos'], proximaAccion: ['proximo paso', 'proxima accion', 'proxima consulta', 'proximo control'],
  };
  // Estas frases son parte de lo que se dice: abren el campo y también quedan en el texto.
  const SE_CONSERVAN = new Set(['cuenta que', 'refiere', 'se realiza', 'se realizo', 'proxima consulta', 'proximo control']);
  const plano = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // Igual largo que el original (NFC): así las posiciones encontradas en uno sirven en el otro.
  const planoIgual = (t) => [...t].map((c) => { const p = plano(c); return p.length === c.length ? p : c; }).join('');
  const PIEZAS = new Set([1, 2, 3, 4].flatMap((c) => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => c * 10 + n)).concat([5, 6, 7, 8].flatMap((c) => [1, 2, 3, 4, 5].map((n) => c * 10 + n))));
  const UNI = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho']; const PALABRA = {};
  ['once', 'doce', 'trece', 'catorce', 'quince', 'dieciseis', 'diecisiete', 'dieciocho'].forEach((p, i) => { PALABRA[p] = 11 + i; }); UNI.slice(1).forEach((u, i) => { PALABRA[`veinti${u}`] = 21 + i; });
  [['treinta', 30], ['cuarenta', 40], ['cincuenta', 50], ['sesenta', 60], ['setenta', 70], ['ochenta', 80]].forEach(([d, n]) => UNI.slice(1).forEach((u, i) => { PALABRA[`${d} y ${u}`] = n + i + 1; }));
  const NUM = `(?:\\d{1,3}(?:[ .]\\d(?!\\d))?|${Object.keys(PALABRA).sort((a, b) => b.length - a.length).join('|')})`;

  function piezasDe(texto) {
    const t = plano(texto); const ok = new Set(); const mal = new Set();
    for (const m of t.matchAll(new RegExp(`\\b(?:piezas?|dientes?|molar|premolar|canino|incisivo)(?: numeros?)? (${NUM}(?:(?:, ?| y | e |,? )${NUM})*)`, 'g'))) for (const x of m[1].matchAll(new RegExp(NUM, 'g'))) { const n = PALABRA[x[0]] || Number(x[0].replace(/[ .]/g, '')); (PIEZAS.has(n) ? ok : mal).add(n); }
    return { ok: [...ok], mal: [...mal] };
  }
  /* Un campo se reconoce al principio de una oración, o en cualquier lugar si lo sigue «dos puntos». Así «no hay cambio de
     diagnóstico» queda como texto y no abre un campo. */
  function organizar(entrada, { actuales = {}, alergias = [] } = {}) {
    const texto = String(entrada || '').normalize('NFC').replace(/\s*\bdos puntos\b\s*/gi, ': ').replace(/\s*\bpunto y aparte\b\s*|\s*\bnueva l[ií]nea\b\s*/gi, '\n').replace(/\s*\bpunto (?:y )?seguido\b\s*/gi, '. ').replace(/[ \t]+/g, ' ').trim();
    const t = planoIgual(texto); const cortes = []; const frases = Object.entries(NOMBRES).flatMap(([k, l]) => l.map((n) => [n, k])).sort((a, b) => b[0].length - a[0].length);
    for (const [n, k] of frases) for (const m of t.matchAll(new RegExp(`(^|[^a-zñ])(${n})(?![a-zñ])(\\s*:)?`, 'g'))) { const i = m.index + m[1].length; const antes = t.slice(0, i).trimEnd(); if (!(m[3] || !antes || /[.;\n]$/.test(antes) || /\n\s*$/.test(t.slice(0, i))) || cortes.some((c) => i < c.fin && i + n.length > c.i)) continue; cortes.push({ i, fin: m.index + m[0].length, k, desde: SE_CONSERVAN.has(n) && !m[3] ? i : m.index + m[0].length }); }
    cortes.sort((a, b) => a.i - b.i); const campos = {}; const limpio = (s) => { const x = s.replace(/^[\s:,;.\-–]+/, '').replace(/[\s,;:]+$/, ''); return x ? x[0].toUpperCase() + x.slice(1) : ''; };
    const suelto = limpio(texto.slice(0, cortes.length ? cortes[0].i : undefined)); cortes.forEach((c, j) => { const v = limpio(texto.slice(c.desde, cortes[j + 1] ? cortes[j + 1].i : undefined)); if (v) campos[c.k] = campos[c.k] ? `${campos[c.k]}\n${v}` : v; });
    const avisos = []; const dichas = piezasDe(texto); const enCampo = campos.piezas ? piezasDe(`piezas ${campos.piezas}`) : { ok: [], mal: [] }; const pz = [...new Set([...enCampo.ok, ...dichas.ok])]; const mal = [...new Set([...enCampo.mal, ...dichas.mal])];
    if (campos.piezas && !enCampo.ok.length) avisos.push(`No se entendió qué piezas: «${campos.piezas}».`); if (pz.length) campos.piezas = pz.join(', '); else delete campos.piezas; if (mal.length) avisos.push(`${mal.join(', ')} no es una pieza dental (numeración FDI): revisalo.`);
    if (campos.medicacion && !/\d+([.,]\d+)?\s*(mg|miligramos?|g|gramos?|ml|mililitros?|mcg|ui|gotas?|comprimidos?|capsulas?|%)/.test(plano(campos.medicacion))) avisos.push('La medicación no tiene dosis.');
    const recetado = plano(`${campos.medicacion || ''} ${campos.indicaciones || ''} ${campos.procedimiento || ''}`); for (const a of alergias) { const n = plano(String(a)).replace(/\(.*?\)/g, ' ').split(/[^a-zñ]+/).filter((w) => w.length > 4 && !['alergia', 'alergico', 'alergica', 'severa', 'grave', 'leve', 'moderada'].includes(w)); if (n.some((w) => recetado.includes(w.slice(0, Math.max(5, w.length - 1))))) avisos.push(`Tiene registrada una alergia: ${a}. Aparece en lo que dictaste.`); }
    const falta = [['motivoConsulta', 'motivo de consulta'], ['diagnostico', 'diagnóstico'], ['procedimiento', 'procedimientos'], ['indicaciones', 'indicaciones'], ['proximaAccion', 'próximo paso']].filter(([k]) => !campos[k] && !(actuales[k] || '').trim()).map((x) => x[1]);
    return { campos, suelto, avisos, falta };
  }

  // ---------- Voz
  const Rec = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  // { listo, idioma } o { motivo } o { instalar }
  async function prepararVoz(modo) {
    if (modo === 'no') return { motivo: 'La voz está apagada en esta clínica. Podés escribir, o usar el dictado de tu teclado.' }; const R = Rec(); if (!R) return { motivo: 'Este navegador no reconoce voz. Podés escribir, o usar el dictado de tu teclado.' };
    if (modo === 'servicio') return { listo: true, idioma: 'es-419' };
    if (typeof R.available !== 'function' || !('processLocally' in R.prototype)) return { motivo: 'Este navegador no puede reconocer voz sin enviarla afuera, así que no se usa. Podés escribir, o usar el dictado de tu teclado.' };
    for (const idioma of IDIOMAS) { let s; try { s = await R.available({ langs: [idioma], processLocally: true }); } catch (_e) { s = 'unavailable'; } if (s === 'available') return { listo: true, idioma, local: true }; if (s === 'downloadable' || s === 'downloading') return { instalar: idioma }; }
    return { motivo: 'El reconocimiento en español no está disponible en este equipo. Podés escribir, o usar el dictado de tu teclado.' };
  }

  async function abrir({ campos, actuales, alergias, alAceptar }) {
    let cfg; try { cfg = await DOVA.get('/historia-clinica/dictado'); } catch (_e) { cfg = { modo: 'no' }; }
    const box = X.modal('Dictar la consulta', '<div data-cuerpo></div>', { ancho: 'ancho' }); const cuerpo = box.querySelector('[data-cuerpo]'); const etiqueta = Object.fromEntries(campos.map(([k, t]) => [k, t])); let rec = null; let oyendo = false; let guardado = '';
    const cortar = () => { oyendo = false; if (rec) { rec.onend = null; try { rec.abort(); } catch (_e) { /* ya estaba cortado */ } rec = null; } };
    // El cuadro se puede cerrar de varias formas: si ya no está, el micrófono se apaga.
    const vigia = setInterval(() => { if (!box.isConnected || !cuerpo.isConnected) { cortar(); clearInterval(vigia); } }, 500);
    async function decir() {
      cuerpo.innerHTML = `<p class="dova-nota">Nombrá cada parte y contá lo que sigue: «motivo de consulta… diagnóstico… procedimiento… indicaciones… próximo paso…». Hacé una pausa antes de cada una, o decí «dos puntos» después.</p>
        <div class="dova-dict-barra"><button type="button" class="dova-btn-secundario" data-mic hidden>Hablar</button><span class="dova-nota" data-voz aria-live="polite"></span></div><label for="dict-t" class="dova-solo-lector">Texto dictado</label><textarea id="dict-t" rows="9" maxlength="8000" placeholder="Motivo de consulta: dolor al masticar. Diagnóstico: … Procedimiento: … en pieza 36. Próximo paso: …">${esc(guardado)}</textarea><p class="dova-nota" data-parcial aria-hidden="true"></p>
        <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="button" class="dova-btn-primary" data-org>Organizar</button></div>`;
      const ta = cuerpo.querySelector('#dict-t'); const mic = cuerpo.querySelector('[data-mic]'); const voz = cuerpo.querySelector('[data-voz]'); const parcial = cuerpo.querySelector('[data-parcial]'); ta.focus(); cuerpo.querySelector('[data-cerrar-modal]').addEventListener('click', () => { cortar(); X.cerrarModal(); });
      cuerpo.querySelector('[data-org]').addEventListener('click', () => { cortar(); guardado = ta.value; if (!guardado.trim()) { toast('Todavía no hay nada dictado', 'error'); ta.focus(); return; } revisar(organizar(guardado, { actuales, alergias })); });
      const estado = (t, on) => { voz.textContent = t; voz.classList.toggle('dova-dict-oyendo', !!on); mic.textContent = on ? 'Parar' : 'Hablar'; mic.setAttribute('aria-pressed', on ? 'true' : 'false'); };
      const v = await prepararVoz(cfg.modo); if (!cuerpo.contains(mic)) return; if (v.motivo) { voz.textContent = v.motivo; return; } mic.hidden = false;
      if (v.instalar) { mic.textContent = 'Preparar este equipo'; voz.textContent = 'La primera vez se descarga el reconocimiento en español. Después funciona sin enviar la voz a ningún lado.'; mic.addEventListener('click', async () => { mic.disabled = true; voz.textContent = 'Descargando…'; let ok = false; try { ok = await Rec().install({ langs: [v.instalar], processLocally: true }); } catch (_e) { /* se avisa abajo */ } guardado = ta.value; if (!ok) { voz.textContent = 'No se pudo preparar. Podés escribir, o usar el dictado de tu teclado.'; mic.hidden = true; } else decir(); }, { once: true }); return; }
      estado(v.local ? 'La voz se reconoce en este equipo.' : 'La voz se envía al servicio del navegador, como autorizó la clínica.');
      mic.addEventListener('click', () => {
        if (oyendo) { cortar(); parcial.textContent = ''; estado('Pausado'); return; }
        rec = new (Rec())(); rec.lang = v.idioma; rec.continuous = true; rec.interimResults = true; if (v.local) rec.processLocally = true; oyendo = true; estado('Escuchando…', true);
        rec.onresult = (e) => { let p = ''; for (let i = e.resultIndex; i < e.results.length; i += 1) { const x = e.results[i][0].transcript.trim(); if (!e.results[i].isFinal) p += `${x} `; else if (x) ta.value = `${ta.value.trimEnd()}${ta.value.trim() ? '\n' : ''}${x}`.slice(0, 8000); } parcial.textContent = p; ta.scrollTop = ta.scrollHeight; };
        rec.onerror = (e) => { if (['no-speech', 'aborted'].includes(e.error)) return; cortar(); estado({ 'not-allowed': 'El navegador no tiene permiso para usar el micrófono.', 'service-not-allowed': 'El navegador no permite el reconocimiento de voz.', 'audio-capture': 'No se encontró un micrófono.', network: 'Sin conexión con el servicio de voz.', 'language-not-supported': 'El español no está disponible en este equipo.' }[e.error] || 'Se cortó el reconocimiento. Probá de nuevo.'); };
        rec.onend = () => { if (oyendo) { try { rec.start(); } catch (_e) { cortar(); estado('Se cortó el reconocimiento. Probá de nuevo.'); } } }; // el navegador corta solo tras un silencio
        try { rec.start(); } catch (_e) { cortar(); estado('No se pudo empezar a escuchar.'); }
      });
    }
    function revisar(r) {
      const claves = campos.map(([k]) => k).filter((k) => r.campos[k]); const filas = (t) => Math.min(6, Math.max(2, Math.ceil(t.length / 70) + t.split('\n').length - 1));
      cuerpo.innerHTML = `<p class="dova-nota">Revisá y corregí. Es lo que dijiste, repartido: DOVA no agrega nada. Se suma al borrador; la consulta se firma aparte.</p>${r.avisos.length ? `<ul class="dova-dict-avisos">${r.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
        ${claves.map((k) => `<div class="dova-dict-prop"><input type="checkbox" id="dc-${k}" data-si="${k}" checked/><label for="dc-${k}"><strong>${esc(etiqueta[k])}</strong>${(actuales[k] || '').trim() ? ' <span class="dova-nota">se agrega a lo que ya está escrito</span>' : ''}</label><span></span><textarea data-v="${k}" aria-label="${esc(etiqueta[k])}" rows="${k === 'piezas' ? 1 : filas(r.campos[k])}">${esc(r.campos[k])}</textarea></div>`).join('')}
        ${r.suelto ? `<div class="dova-dict-prop"><input type="checkbox" id="dc-suelto" data-suelto/><label for="dc-suelto"><strong>Sin ubicar</strong> <span class="dova-nota">elegí dónde va, o dejalo afuera</span></label><span></span><span><select data-donde aria-label="Dónde va lo que quedó sin ubicar"><option value="">No sumarlo</option>${campos.filter(([k]) => k !== 'piezas').map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select><textarea data-vs aria-label="Texto sin ubicar" rows="${filas(r.suelto)}">${esc(r.suelto)}</textarea></span></div>` : ''}
        ${r.falta.length ? `<p class="dova-nota"><strong>Falta:</strong> ${esc(r.falta.join(', '))}.</p>` : ''}<div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-volver>Volver a dictar</button><button type="button" class="dova-btn-primary" data-sumar>Sumar a la consulta</button></div>`;
      const donde = cuerpo.querySelector('[data-donde]'); const cs = cuerpo.querySelector('[data-suelto]'); if (donde) { donde.addEventListener('change', () => { cs.checked = !!donde.value; }); cs.addEventListener('change', () => { if (!cs.checked) donde.value = ''; else if (!donde.value) donde.focus(); }); }
      cuerpo.querySelector('[data-volver]').addEventListener('click', decir);
      cuerpo.querySelector('[data-sumar]').addEventListener('click', async () => {
        const d = {}; cuerpo.querySelectorAll('[data-si]:checked').forEach((c) => { const v = cuerpo.querySelector(`[data-v="${c.dataset.si}"]`).value.trim(); if (v) d[c.dataset.si] = v; }); if (cs && cs.checked) { const v = cuerpo.querySelector('[data-vs]').value.trim(); if (!donde.value) { toast('Elegí dónde va lo que quedó sin ubicar, o desmarcalo', 'error'); donde.focus(); return; } if (v) d[donde.value] = d[donde.value] ? `${v}\n${d[donde.value]}` : v; }
        if (!Object.keys(d).length) { toast('No hay nada marcado', 'error'); return; } cortar(); X.cerrarModal(); await alAceptar(d); toast('Sumado al borrador', 'ok');
      });
    }
    await decir();
  }

  // ---------- Configuración → Dictado
  async function tarjetaConfiguracion(elMain) {
    if (!puede('clinica.config.manage') || !puede('historia_clinica.edit', 'pacientes.clinical.edit')) return; let c; try { c = await DOVA.get('/historia-clinica/dictado'); } catch (_e) { return; }
    const s = document.createElement('section'); s.id = 'cfg-dictado'; const op = (v, t, d) => `<label class="dova-dict-prop"><input type="radio" name="dictado" value="${v}" ${c.modo === v ? 'checked' : ''}/><span><strong>${t}</strong><br/><span class="dova-nota">${d}</span></span></label>`;
    s.innerHTML = `<h2 class="dova-view-title" style="margin-top:32px">Dictado en la consulta</h2><p class="dova-nota">En la consulta, «Dictar» reparte lo dicho en los campos y el profesional lo revisa antes de sumarlo. Elegí cómo se pasa la voz a texto. DOVA nunca guarda el audio.</p>
      ${op('no', 'Sin voz', 'Se escribe, o se usa el dictado propio del teclado.')}${op('equipo', 'Solo en el equipo', 'La voz no sale de la computadora. Funciona en versiones recientes de Chrome; donde no se pueda, no se usa.')}${op('servicio', 'Con el servicio del navegador', 'La voz se envía a la empresa que hace el navegador (Google, Microsoft o Apple), fuera del Paraguay.')}
      <label class="dova-dict-prop" data-ac ${c.modo === 'servicio' ? '' : 'hidden'}><input type="checkbox" name="acepto" ${c.modo === 'servicio' ? 'checked' : ''}/><span>Autorizo ese envío en nombre de la clínica, que lo informará a sus pacientes.</span></label>
      <p class="dova-nota">${c.en ? `Última elección: ${esc(c.por || '')}, ${fmtFechaHora(c.en)}.` : ''}</p><button type="button" class="dova-btn-primary" data-guardar>Guardar</button>`;
    elMain.appendChild(s); const ac = s.querySelector('[data-ac]'); s.querySelectorAll('[name=dictado]').forEach((r) => r.addEventListener('change', () => { ac.hidden = r.value !== 'servicio'; }));
    s.querySelector('[data-guardar]').addEventListener('click', async () => { try { await DOVA.put('/historia-clinica/dictado', { modo: s.querySelector('[name=dictado]:checked').value, acepto: s.querySelector('[name=acepto]').checked }); toast('Guardado', 'ok'); } catch (e) { toast(e.message, 'error'); } });
  }
  return { abrir, organizar, tarjetaConfiguracion };
})();
window.DovaDictado = DovaDictado;
