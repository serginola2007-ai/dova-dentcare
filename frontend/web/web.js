/* Página web pública de la clínica (DOVA): reserva turnos, registra pacientes y recibe
   consultas directamente en DOVA (API /api/web/publico). */
(() => {
  const API = '/api/web/publico';
  // Clínica de esta página: sale de la dirección /c/<código>/… y viaja en cada pedido.
  const CLINICA = (location.pathname.match(/^\/c\/([a-z0-9][a-z0-9-]*)\//) || [])[1] || '';
  const CAB = CLINICA ? { 'X-DOVA-Clinica': CLINICA } : {};
  const deClinica = (ruta, c = CLINICA) => (c ? `${ruta}?clinica=${encodeURIComponent(c)}` : ruta); // para imágenes, que no llevan cabeceras
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const gs = (n) => (Number.isFinite(Number(n)) ? `Gs. ${Math.round(Number(n)).toLocaleString('es-PY')}` : '-');
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const DIAS_C = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
  const fechaLarga = (iso) => new Intl.DateTimeFormat('es-PY', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
  const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const hoyIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date());

  async function api(ruta, { method = 'GET', body } = {}) {
    let r;
    try { r = await fetch(API + ruta, { method, headers: body ? { ...CAB, 'Content-Type': 'application/json' } : CAB, body: body ? JSON.stringify(body) : undefined }); }
    catch (_e) { throw new Error('No hay conexión. Revisá tu internet y probá de nuevo.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || 'No se pudo completar. Probá de nuevo en unos minutos.');
    return j;
  }
  let avisoTmr;
  function aviso(msg) { const a = $('[data-aviso]'); a.textContent = msg; a.hidden = false; clearTimeout(avisoTmr); avisoTmr = setTimeout(() => { a.hidden = true; }, 4500); }

  // Turnos reservados en este dispositivo (para volver a verlos).
  const MIS = `dova-mis-turnos${CLINICA ? `:${CLINICA}` : ''}`;
  const misTurnos = () => { try { return JSON.parse(localStorage.getItem(MIS) || '[]'); } catch (_e) { return []; } };
  const guardarTurno = (t) => { try { const l = misTurnos().filter((x) => x.token !== t.token); l.unshift(t); localStorage.setItem(MIS, JSON.stringify(l.slice(0, 10))); } catch (_e) { /* modo privado */ } };

  // ---- Sesión del paciente (cuenta en la web) ----
  // La sesión viaja en una cookie HttpOnly que esta página no puede leer: acá
  // solo se recuerda el nombre para saludar y saber si hay una cuenta abierta.
  const SES = `dova-web-sesion${CLINICA ? `:${CLINICA}` : ''}`;
  const sesion = () => { try { return JSON.parse(localStorage.getItem(SES) || 'null'); } catch (_e) { return null; } };
  const guardarSesion = (x) => { try { localStorage.setItem(SES, JSON.stringify({ nombre: x.nombre, apellido: x.apellido })); } catch (_e) { /* modo privado */ } };
  const cerrarSesion = () => { try { localStorage.removeItem(SES); } catch (_e) { /* */ } };
  let migrando = null;
  async function cuentaApi(ruta, { method = 'GET', body, form, blob } = {}) {
    const s = sesion();
    // Versión anterior: el token estaba guardado en el navegador. Se pasa a la cookie y se borra.
    if (s && s.token && !migrando) {
      migrando = fetch('/api/web/cuenta/migrar-sesion', { method: 'POST', credentials: 'same-origin', headers: { Authorization: `Bearer ${s.token}`, 'X-DOVA-CSRF': '1' } })
        .then(() => guardarSesion(s)).catch(() => {});
    }
    if (migrando) await migrando;
    const h = { ...CAB, 'X-DOVA-CSRF': '1' };
    if (body) h['Content-Type'] = 'application/json';
    let r;
    try { r = await fetch(`/api/web/cuenta${ruta}`, { method, headers: h, credentials: 'same-origin', body: form || (body ? JSON.stringify(body) : undefined) }); }
    catch (_e) { throw new Error('No hay conexión. Revisá tu internet y probá de nuevo.'); }
    if (r.status === 401 && s && !ruta.startsWith('/ingresar') && !ruta.startsWith('/activar') && !ruta.startsWith('/registro')) { cerrarSesion(); location.href = `ingresar.html?volver=${encodeURIComponent(location.pathname.split('/').pop() + location.hash)}`; throw new Error('Tu sesión venció'); }
    if (blob && r.ok) return r.blob();
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error((j.error && j.error.message) || 'No se pudo completar. Probá de nuevo.'), { codigo: j.error && j.error.details && j.error.details.codigo });
    return j;
  }
  async function bajarPdf(ruta, nombre) {
    try {
      const b = await cuentaApi(ruta, { blob: true });
      const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = nombre; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 1500);
    } catch (e) { aviso(e.message); }
  }

  let info = null;
  const st = { tratamientoId: null, odontologoId: null, fecha: null, hora: null, paso: 1, mes: null, dias: {} };

  // =================================================================== inicio
  // Cada página trae solo sus bloques; acá se activa lo que haya en la página actual.
  const hay = (sel) => !!$(sel);
  const params = new URLSearchParams(location.search);
  // Antes y después: el control deslizante mueve la línea (también con el teclado).
  function comparador() {
    $$('[data-comparar]').forEach((f) => {
      const r = $('[data-comparar-rango]', f);
      const mover = () => f.style.setProperty('--pos', `${r.value}%`);
      r.addEventListener('input', mover); mover();
    });
  }
  async function iniciar() {
    menuCelular();
    comparador();
    // Enlaces viejos (todo en una página): #turno=… ahora vive en mi-turno.html
    const viejo = location.hash.match(/^#turno=([\w-]{20,})/);
    if (viejo) { location.replace(`mi-turno.html#t=${viejo[1]}`); return; }
    try { info = await api('/info'); } catch (e) {
      const d = $('[data-libres]') || $('[data-reserva]') || $('main');
      if (d) d.insertAdjacentHTML('afterbegin', `<p class="error">${esc(e.message)}</p>`);
      return;
    }
    pintarDatos();
    const pausadas = !info.reservasActivas;
    if (hay('[data-libres]')) {
      if (pausadas) $('[data-libres]').innerHTML = '<p class="libres-vacio">Las reservas online están pausadas por ahora. Escribinos por WhatsApp o llamanos.</p>';
      else cargarLibres();
    }
    // Enlace del aviso de control periódico (#c=…): reserva sin cargar datos.
    const ctl = location.hash.match(/^#c=([\w-]{20,100})$/);
    if (ctl && hay('[data-reserva]')) {
      try {
        const a = await apiAviso(encodeURIComponent(ctl[1]));
        if (a.tipo === 'control') {
          st.control = { token: ctl[1], nombre: a.nombre, titulo: a.control };
          if (a.tratamientoId && info.tratamientos.some((t) => t.id === a.tratamientoId)) st.tratamientoId = a.tratamientoId;
          if (a.odontologoId && info.odontologos.some((o) => o.id === a.odontologoId)) st.odontologoId = a.odontologoId;
        }
      } catch (e) { $('[data-reserva]').insertAdjacentHTML('beforebegin', `<p class="error">${esc(e.message)}</p>`); }
    }
    if (hay('[data-reserva]')) {
      if (pausadas) { $('[data-reserva]').innerHTML = '<p>Las reservas online están pausadas por ahora. Comunicate con la clínica para coordinar tu turno.</p>'; $('[data-pasos]').hidden = true; }
      else {
        // Llega con algo ya elegido desde otra página: tratamiento (t), profesional (o), día y hora (f, h).
        const num = (k) => (/^\d+$/.test(params.get(k) || '') ? Number(params.get(k)) : null);
        st.tratamientoId = info.tratamientos.some((t) => t.id === num('t')) ? num('t') : null;
        st.odontologoId = info.odontologos.some((o) => o.id === num('o')) ? num('o') : null;
        const f = params.get('f'); const h = params.get('h');
        if (/^\d{4}-\d{2}-\d{2}$/.test(f || '') && /^\d{2}:\d{2}$/.test(h || '')) { st.fecha = f; st.hora = h; st.paso = 4; }
        else st.paso = st.control ? (st.odontologoId ? 3 : 2) : (st.odontologoId ? 3 : st.tratamientoId ? 2 : 1);
        if (st.control) $('[data-reserva]').insertAdjacentHTML('beforebegin', `<p class="aviso-control">Hola, ${esc(st.control.nombre)}: elegí el día para tu <strong>${esc(st.control.titulo.toLowerCase())}</strong>. Tus datos ya los tenemos.</p>`);
        pintarPaso();
      }
    }
    if (hay('[data-vista-turno]')) { window.addEventListener('hashchange', ruteoTurno); ruteoTurno(); }
    if (hay('[data-vista-pago]')) paginaPago();
    if (hay('[data-vista-oferta]')) paginaOferta();
    if (hay('[data-vista-encuesta]')) paginaEncuesta();
    if (hay('[data-vista-seguis]')) paginaSeguis();
    if (hay('[data-vista-indicaciones]')) paginaIndicaciones();
    const ses = sesion();
    $$('[data-nav-cuenta]').forEach((a) => { a.textContent = ses ? `Hola, ${ses.nombre}` : 'Ingresar'; });
    if (hay('[data-acceso]')) paginaIngresar();
    if (hay('[data-cuenta]')) paginaCuenta();
    if (hay('[data-form-ficha]')) formFicha();
    if (hay('[data-form-consulta]')) formConsulta();
  }

  function ruteoTurno() {
    const m = location.hash.match(/^#t=([\w-]{20,})/);
    if (m) verTurno(m[1]); else verMisTurnos();
    window.scrollTo(0, 0);
  }

  // Menú en el celular (botón ☰)
  function menuCelular() {
    const b = $('[data-menu]'); const nav = $('.cabecera-nav'); if (!b || !nav) return;
    b.addEventListener('click', () => { const abierto = nav.classList.toggle('abierto'); b.setAttribute('aria-expanded', String(abierto)); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('abierto')) { nav.classList.remove('abierto'); b.setAttribute('aria-expanded', 'false'); b.focus(); } });
  }

  function linkWa(texto) {
    const n = String(info.whatsapp || '').replace(/\D/g, '');
    if (!n) return null;
    const num = n.startsWith('0') ? `595${n.slice(1)}` : n.length === 9 && n.startsWith('9') ? `595${n}` : n;
    return `https://wa.me/${num}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
  }

  function pintarDatos() {
    const pagina = document.title.trim();
    if (!$('title[data-nombre-listo]')) document.title = pagina && pagina !== 'Clínica odontológica' ? `${pagina} — ${info.nombre}` : `${info.nombre} — Clínica odontológica`;
    $$('[data-nombre]').forEach((e) => { e.textContent = info.nombre; });
    $('[data-marca]').textContent = info.nombre;
    if (info.eslogan && hay('[data-eslogan]')) $('[data-eslogan]').textContent = info.eslogan;
    if (info.presentacion && hay('[data-presentacion]')) $('[data-presentacion]').textContent = info.presentacion;
    // Logo cargado en DOVA (Facturación → Configuración); si no hay, el diente de la marca.
    if (info.tieneLogo) { const l = $('[data-logo]'); l.src = deClinica(`${API}/logo`); l.hidden = false; l.alt = ''; $('[data-diente]').hidden = true; }
    const wa = linkWa('Hola, quería hacer una consulta.');
    $$('[data-wa]').forEach((b) => { if (wa) { b.href = wa; b.hidden = false; } });

    // Tratamientos agrupados por categoría
    const grupos = {};
    for (const t of info.tratamientos) (grupos[t.categoria || 'General'] ||= []).push(t);
    if (hay('[data-tratamientos]')) $('[data-tratamientos]').innerHTML = Object.entries(grupos).map(([cat, ts]) => `
      <div class="trat-grupo"><h3>${esc(cat)}</h3>
        ${ts.map((t) => `<div class="trat"><div><strong>${esc(t.nombre)}</strong>${t.descripcion ? `<p>${esc(t.descripcion)}</p>` : ''}</div>
          <div class="trat-dato">${t.precio ? `<b>Desde ${gs(t.precio)}</b>` : ''}${t.duracion} min${info.reservasActivas ? `<a class="trat-reservar" href="reservar.html?t=${t.id}">Reservar</a>` : ''}</div></div>`).join('')}</div>`).join('')
      || '<p class="cargando">Pronto vas a ver acá los tratamientos.</p>';

    // Equipo (el color es el mismo que usa la agenda de DOVA)
    if (hay('[data-equipo]')) $('[data-equipo]').innerHTML = info.odontologos.map((o) => `<li><span class="inicial" style="background:${/^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : '#B96A47'}">${esc((o.nombre.replace(/^(Dra?\.|Lic\.)\s*/i, '')[0] || '?').toUpperCase())}</span>
      <div><strong>${esc(o.nombre)}</strong><small>${esc(o.especialidad || 'Odontología general')}</small>${info.reservasActivas ? `<a class="trat-reservar" href="reservar.html?o=${o.id}">Reservar con ${esc(o.nombre.split(' ').slice(0, 2).join(' '))}</a>` : ''}</div></li>`).join('')
      || '<li>Pronto vas a conocer acá al equipo.</li>';

    // Horarios de atención
    const hoy = new Date(`${hoyIso()}T12:00:00Z`).getUTCDay();
    // Horario de hoy (portada)
    if (hay('[data-hoy]')) { const r = info.horarios[hoy] || []; $('[data-hoy]').textContent = r.length ? `Hoy atendemos de ${r.map(([a, b]) => `${a} a ${b}`).join(' y ')}.` : 'Hoy la clínica está cerrada.'; }
    if (hay('[data-horarios]')) $('[data-horarios]').innerHTML = `<caption class="ayuda" style="text-align:left;padding-bottom:6px">Horario de atención</caption>${[1, 2, 3, 4, 5, 6, 0].map((d) => {
      const r = info.horarios[d] || [];
      return `<tr class="${d === hoy ? 'hoy' : ''}"><td>${mayus(DIAS[d])}</td><td>${r.length ? r.map(([a, b]) => `${a} a ${b}`).join(' y ') : 'Cerrado'}</td></tr>`;
    }).join('')}`;
    const c = [];
    if (info.direccion) c.push(`<li>${esc(info.direccion)}</li>`);
    if (info.telefono) c.push(`<li>Teléfono: <a href="tel:${esc(info.telefono.replace(/[^\d+]/g, ''))}">${esc(info.telefono)}</a></li>`);
    if (wa) c.push(`<li>WhatsApp: <a href="${esc(wa)}" target="_blank" rel="noopener">${esc(info.whatsapp)}</a></li>`);
    if (info.email) c.push(`<li>Email: <a href="mailto:${esc(info.email)}">${esc(info.email)}</a></li>`);
    if (info.instagram) c.push(`<li>Instagram: <a href="https://instagram.com/${esc(info.instagram.replace(/^@|https?:\/\/(www\.)?instagram\.com\//g, ''))}" target="_blank" rel="noopener">${esc(info.instagram)}</a></li>`);
    if (hay('[data-contacto]')) $('[data-contacto]').innerHTML = c.join('') || (hay('[data-sin-contacto]') ? '<li>Consultá en la recepción de la clínica.</li>' : '');
    if (info.mapaUrl && hay('[data-mapa]')) { const m = $('[data-mapa]'); m.innerHTML = `<iframe src="${esc(info.mapaUrl)}" title="Cómo llegar" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`; m.hidden = false; }
  }

  // =================================================================== horarios libres (portada)
  // Seis por día: si hay lugar a la mañana y a la tarde, tres de cada uno (no solo las primeras horas).
  const muestra = (l) => { const am = l.filter((h) => h < '12:00'); const pm = l.filter((h) => h >= '12:00'); return am.length && pm.length ? [...am.slice(0, Math.max(3, 6 - pm.length)), ...pm.slice(0, Math.max(3, 6 - am.length))] : l.slice(0, 6); };
  async function cargarLibres() {
    const cont = $('[data-libres]');
    try {
      const d = await api('/disponibilidad');
      const fechas = Object.keys(d.dias).sort().slice(0, 3);
      if (!fechas.length) { cont.innerHTML = '<p class="libres-vacio">No quedan horarios libres en los próximos días. Escribinos y te buscamos un lugar.</p>'; return; }
      const dias = await Promise.all(fechas.map((f) => api(`/disponibilidad?fecha=${f}`)));
      const hoy = hoyIso();
      cont.innerHTML = dias.map((x) => `<div class="libres-dia"><h3>${x.fecha === hoy ? 'Hoy' : mayus(fechaLarga(x.fecha))}</h3>
        <div class="libres-horas">${muestra(x.horarios).map((h) => `<button type="button" class="hora-chip" data-f="${x.fecha}" data-h="${h}" aria-label="Reservar ${esc(fechaLarga(x.fecha))} a las ${h}">${h}</button>`).join('')}</div></div>`).join('');
      $$('.hora-chip', cont).forEach((b) => b.addEventListener('click', () => { location.href = `reservar.html?f=${b.dataset.f}&h=${b.dataset.h}`; }));
    } catch (e) { cont.innerHTML = `<p class="libres-vacio">${esc(e.message)}</p>`; }
  }

  // =================================================================== reserva en 4 pasos
  const tratElegido = () => info.tratamientos.find((t) => t.id === st.tratamientoId);
  const odoElegido = () => info.odontologos.find((o) => o.id === st.odontologoId);
  function marcarPasos() {
    $$('[data-paso-ind]').forEach((li) => {
      const n = Number(li.dataset.pasoInd);
      li.classList.toggle('activo', n === st.paso); li.classList.toggle('hecho', n < st.paso);
      if (n === st.paso) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
  }
  function irPaso(n) { st.paso = n; pintarPaso(); const r = $('#reservar'); if (r.getBoundingClientRect().top < 0) r.scrollIntoView(); }
  function resumenHtml() {
    const t = tratElegido(); const o = odoElegido();
    return `<div class="resumen"><span><b>${esc(t ? t.nombre : 'Consulta general')}</b></span><span>${esc(o ? o.nombre : 'Cualquier profesional')}</span>
      ${st.fecha ? `<span>${esc(mayus(fechaLarga(st.fecha)))}${st.hora ? ` a las ${st.hora}` : ''}</span>` : ''}</div>`;
  }

  function pintarPaso() {
    marcarPasos();
    const c = $('[data-reserva]');
    if (st.paso === 1) {
      c.innerHTML = `<h3>¿Qué necesitás?</h3><p class="reserva-ayuda">Si no sabés, elegí “Consulta general” y lo vemos en la clínica.</p>
        <div class="opciones" role="group" aria-label="Tratamiento">
          <button type="button" class="opcion" data-t="" aria-pressed="${st.tratamientoId === null}"><div><strong>Consulta general</strong><small>Revisión y diagnóstico</small></div></button>
          ${info.tratamientos.map((t) => `<button type="button" class="opcion" data-t="${t.id}" aria-pressed="${st.tratamientoId === t.id}"><div><strong>${esc(t.nombre)}</strong><small>${t.duracion} min${t.precio ? ` · desde ${gs(t.precio)}` : ''}</small></div></button>`).join('')}
        </div>`;
      $$('[data-t]', c).forEach((b) => b.addEventListener('click', () => { st.tratamientoId = b.dataset.t ? Number(b.dataset.t) : null; st.fecha = null; st.hora = null; irPaso(2); }));
    } else if (st.paso === 2) {
      c.innerHTML = `${resumenHtml()}<h3>¿Con quién te querés atender?</h3><p class="reserva-ayuda">“Cualquier profesional” te muestra más horarios.</p>
        <div class="opciones" role="group" aria-label="Profesional">
          <button type="button" class="opcion" data-o="" aria-pressed="${st.odontologoId === null}"><span class="punto" style="background:var(--encia)"></span><div><strong>Cualquier profesional</strong><small>El primer horario libre</small></div></button>
          ${info.odontologos.map((o) => `<button type="button" class="opcion" data-o="${o.id}" aria-pressed="${st.odontologoId === o.id}"><span class="punto" style="background:${/^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : 'var(--cobalto)'}"></span><div><strong>${esc(o.nombre)}</strong><small>${esc(o.especialidad || 'Odontología general')}</small></div></button>`).join('')}
        </div><div class="reserva-pie"><button type="button" class="boton-texto" data-atras>Volver</button></div>`;
      $$('[data-o]', c).forEach((b) => b.addEventListener('click', () => { st.odontologoId = b.dataset.o ? Number(b.dataset.o) : null; st.fecha = null; st.hora = null; irPaso(3); }));
      $('[data-atras]', c).addEventListener('click', () => irPaso(1));
    } else if (st.paso === 3) {
      pasoCalendario(c);
    } else {
      pasoDatos(c);
    }
  }

  const filtros = () => new URLSearchParams(Object.entries({ tratamientoId: st.tratamientoId || '', odontologoId: st.odontologoId || '' }).filter(([, v]) => v)).toString();

  async function pasoCalendario(c) {
    c.innerHTML = `${resumenHtml()}<h3>Elegí el día y la hora</h3><p class="reserva-ayuda">Los días marcados tienen horarios libres.</p>
      <div class="calendario"><div data-cal><p class="cargando">Buscando días libres…</p></div><div class="horas" data-horas><p class="cargando">Elegí un día del calendario.</p></div></div>
      <div class="reserva-pie"><button type="button" class="boton-texto" data-atras>Volver</button></div>`;
    $('[data-atras]', c).addEventListener('click', () => irPaso(2));
    try {
      const d = await api(`/disponibilidad?${filtros()}`);
      st.dias = d.dias; st.desde = d.desde; st.hasta = d.hasta;
      const primero = Object.keys(d.dias).sort()[0];
      if (!primero) { $('[data-cal]', c).innerHTML = '<p>No hay horarios libres para esta elección en los próximos días. Probá con “Cualquier profesional” o escribinos.</p>'; $('[data-horas]', c).innerHTML = ''; return; }
      st.mes = (st.fecha || primero).slice(0, 7);
      pintarMes(c);
      elegirDia(c, st.fecha && d.dias[st.fecha] ? st.fecha : primero);
    } catch (e) { $('[data-cal]', c).innerHTML = `<p class="error">${esc(e.message)}</p>`; }
  }
  function pintarMes(c) {
    const [y, m] = st.mes.split('-').map(Number);
    const primerDia = new Date(Date.UTC(y, m - 1, 1)); const diasMes = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const offset = (primerDia.getUTCDay() + 6) % 7;
    const nombreMes = mayus(new Intl.DateTimeFormat('es-PY', { month: 'long', timeZone: 'UTC' }).format(primerDia)) + ` ${y}`;
    const celdas = [];
    for (let i = 0; i < offset; i++) celdas.push('<span></span>');
    for (let d = 1; d <= diasMes; d++) {
      const f = `${st.mes}-${String(d).padStart(2, '0')}`;
      const libre = !!st.dias[f];
      celdas.push(`<button type="button" class="dia ${libre ? 'libre' : ''} ${st.fecha === f ? 'elegido' : ''}" data-dia="${f}" ${libre ? '' : 'disabled'} aria-label="${esc(fechaLarga(f))}${libre ? '' : ', sin horarios'}">${d}</button>`);
    }
    const prev = `${st.mes}-01` > st.desde; const next = `${st.mes}-31` < st.hasta;
    $('[data-cal]', c).innerHTML = `<div class="mes-cab"><button type="button" data-mes="-1" ${prev ? '' : 'disabled'} aria-label="Mes anterior">‹</button><strong>${esc(nombreMes)}</strong><button type="button" data-mes="1" ${next ? '' : 'disabled'} aria-label="Mes siguiente">›</button></div>
      <div class="mes">${DIAS_C.map((x) => `<span class="dsem">${x}</span>`).join('')}${celdas.join('')}</div>`;
    $$('[data-dia]', c).forEach((b) => b.addEventListener('click', () => elegirDia(c, b.dataset.dia)));
    $$('[data-mes]', c).forEach((b) => b.addEventListener('click', () => { const dt = new Date(Date.UTC(y, m - 1 + Number(b.dataset.mes), 1)); st.mes = dt.toISOString().slice(0, 7); pintarMes(c); }));
  }
  async function elegirDia(c, f) {
    st.fecha = f; st.hora = null;
    $$('[data-dia]', c).forEach((b) => b.classList.toggle('elegido', b.dataset.dia === f));
    const h = $('[data-horas]', c); h.innerHTML = '<p class="cargando">Cargando horarios…</p>';
    try {
      const d = await api(`/disponibilidad?${filtros()}&fecha=${f}`);
      if (!d.horarios.length) { h.innerHTML = `<h4>${esc(mayus(fechaLarga(f)))}</h4><p>Ese día se completó. Elegí otro.</p>`; return; }
      const man = d.horarios.filter((x) => x < '13:00'); const tar = d.horarios.filter((x) => x >= '13:00');
      const grupo = (t, l) => (l.length ? `<p class="franja">${t}</p><div class="horas-grilla">${l.map((x) => `<button type="button" class="hora" data-hora="${x}" aria-pressed="false">${x}</button>`).join('')}</div>` : '');
      h.innerHTML = `<h4>${esc(mayus(fechaLarga(f)))}</h4>${grupo('Mañana', man)}${grupo('Tarde', tar)}`;
      $$('[data-hora]', h).forEach((b) => b.addEventListener('click', () => { st.hora = b.dataset.hora; irPaso(4); }));
    } catch (e) { h.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
  }

  function camposPersona(pref) {
    return `<div class="campo-fila">
        <div class="campo"><label for="${pref}-nom">Nombre</label><input id="${pref}-nom" name="nombre" autocomplete="given-name" maxlength="120" required /></div>
        <div class="campo"><label for="${pref}-ape">Apellido</label><input id="${pref}-ape" name="apellido" autocomplete="family-name" maxlength="120" required /></div>
      </div>
      <div class="campo-fila">
        <div class="campo"><label for="${pref}-ci">Cédula</label><input id="${pref}-ci" name="ci" inputmode="numeric" maxlength="20" required /></div>
        <div class="campo"><label for="${pref}-tel">Celular o WhatsApp</label><input id="${pref}-tel" name="telefono" type="tel" autocomplete="tel" maxlength="60" placeholder="0981 123 456" required /></div>
      </div>
      <div class="campo-fila">
        <div class="campo"><label for="${pref}-mail">Email <span class="opcional">(opcional)</span></label><input id="${pref}-mail" name="email" type="email" autocomplete="email" maxlength="150" /></div>
        <div class="campo"><label for="${pref}-nac">Fecha de nacimiento <span class="opcional">(opcional)</span></label><input id="${pref}-nac" name="fechaNacimiento" type="date" max="${hoyIso()}" /></div>
      </div>`;
  }
  const leer = (form) => Object.fromEntries(new FormData(form).entries());

  function pasoDatos(c) {
    if (st.control) {
      c.innerHTML = `${resumenHtml()}<h3>Confirmá tu turno</h3><p class="reserva-ayuda">Reservás como <strong>${esc(st.control.nombre)}</strong> (desde el enlace que te mandamos).</p>
        <p class="error" data-error role="alert" hidden></p>
        <div class="reserva-pie"><button type="button" class="boton-texto" data-atras>Cambiar día u hora</button><button class="boton" type="button" data-confirmar-control>Confirmar turno</button></div>`;
      $('[data-atras]', c).addEventListener('click', () => irPaso(st.fecha ? 3 : 1));
      const btn = $('[data-confirmar-control]', c);
      btn.addEventListener('click', async () => {
        const err = $('[data-error]', c); err.hidden = true; btn.disabled = true; btn.textContent = 'Reservando…';
        try {
          const r = await apiAviso(`${encodeURIComponent(st.control.token)}/reservar`, { method: 'POST', body: { tratamientoId: st.tratamientoId, odontologoId: st.odontologoId, fecha: st.fecha, hora: st.hora } });
          guardarTurno({ token: r.token, fecha: st.fecha, hora: st.hora, motivo: st.control.titulo });
          try { sessionStorage.setItem('dova-recien', '1'); } catch (_e) { /* */ }
          location.href = `mi-turno.html#t=${r.token}`;
        } catch (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Confirmar turno'; if (/ocup/.test(e.message)) st.hora = null; }
      });
      return;
    }
    const ses = sesion();
    if (ses) {
      c.innerHTML = `${resumenHtml()}<h3>Confirmá tu turno</h3><p class="reserva-ayuda">Reservás como <strong>${esc(ses.nombre)} ${esc(ses.apellido || '')}</strong>. <a href="#" data-otro>¿No sos vos?</a></p>
        <form class="formulario" data-form-reserva novalidate>
          <div class="campo"><label for="r-com">¿Algo que debamos saber? <span class="opcional">(opcional)</span></label><textarea id="r-com" name="comentario" rows="2" maxlength="500"></textarea></div>
          <p class="error" data-error role="alert" hidden></p>
          <div class="reserva-pie"><button type="button" class="boton-texto" data-atras>Cambiar día u hora</button><button class="boton" type="submit">Confirmar turno</button></div>
        </form>`;
      $('[data-otro]', c).addEventListener('click', (e) => { e.preventDefault(); cerrarSesion(); pasoDatos(c); $$('[data-nav-cuenta]').forEach((a) => { a.textContent = 'Ingresar'; }); });
      $('[data-atras]', c).addEventListener('click', () => irPaso(st.fecha ? 3 : 1));
      const form = $('[data-form-reserva]', c);
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const err = $('[data-error]', form); err.hidden = true; const btn = $('button[type=submit]', form);
        btn.disabled = true; btn.textContent = 'Reservando…';
        try {
          const r = await cuentaApi('/reservar', { method: 'POST', body: { tratamientoId: st.tratamientoId, odontologoId: st.odontologoId, fecha: st.fecha, hora: st.hora, comentario: form.comentario.value } });
          try { sessionStorage.setItem('dova-recien', '1'); } catch (_e) { /* */ }
          guardarTurno({ token: r.token, fecha: st.fecha, hora: st.hora, motivo: (tratElegido() || {}).nombre || 'Consulta' });
          location.href = 'mi-cuenta.html#turnos';
        } catch (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Confirmar turno'; }
      });
      return;
    }
    c.innerHTML = `${resumenHtml()}<h3>Tus datos</h3><p class="reserva-ayuda">Los usamos solo para tu turno. Si ya sos paciente, con tu cédula te encontramos.${info.cuentasActivas ? ` ¿Tenés cuenta? <a href="ingresar.html?volver=${encodeURIComponent(`reservar.html?${new URLSearchParams(Object.entries({ t: st.tratamientoId || '', o: st.odontologoId || '', f: st.fecha, h: st.hora }).filter(([, v]) => v))}`)}">Ingresá</a> y no cargues nada.` : ''}</p>
      <form class="formulario" data-form-reserva novalidate>
        ${camposPersona('r')}
        <div class="campo"><label for="r-com">¿Algo que debamos saber? <span class="opcional">(opcional)</span></label><textarea id="r-com" name="comentario" rows="2" maxlength="500" placeholder="Por ejemplo: me duele una muela de abajo"></textarea></div>
        <label class="check"><input type="checkbox" name="acepta" required /> Acepto que ${esc(info.nombre)} use estos datos para darme el turno y contactarme. <a href="privacidad.html" target="_blank" rel="noopener">Ver aviso de privacidad</a></label>
        <div class="trampa" aria-hidden="true"><label>Sitio <input name="sitio" tabindex="-1" autocomplete="off" /></label></div>
        <p class="error" data-error role="alert" hidden></p>
        <div class="reserva-pie"><button type="button" class="boton-texto" data-atras>Cambiar día u hora</button><button class="boton" type="submit">Confirmar turno</button></div>
      </form>`;
    $('[data-atras]', c).addEventListener('click', () => irPaso(st.fecha ? 3 : 1));
    const form = $('[data-form-reserva]', c);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const err = $('[data-error]', form); err.hidden = true;
      const btn = $('button[type=submit]', form);
      const d = leer(form);
      const falta = !d.nombre.trim() ? 'Escribí tu nombre' : !d.apellido.trim() ? 'Escribí tu apellido' : !d.ci.trim() ? 'Escribí tu cédula' : d.telefono.replace(/\D/g, '').length < 6 ? 'Escribí tu celular o WhatsApp' : !form.acepta.checked ? 'Marcá la casilla para aceptar el uso de tus datos' : null;
      if (falta) { err.textContent = falta; err.hidden = false; return; }
      btn.disabled = true; btn.textContent = 'Reservando…';
      try {
        const r = await api('/reservar', { method: 'POST', body: { ...d, acepta: true, tratamientoId: st.tratamientoId, odontologoId: st.odontologoId, fecha: st.fecha, hora: st.hora } });
        guardarTurno({ token: r.token, fecha: r.turno.fecha, hora: r.turno.hora, motivo: r.turno.motivo });
        try { sessionStorage.setItem('dova-recien', '1'); } catch (_e) { /* */ }
        location.href = `mi-turno.html#t=${r.token}`;
      } catch (e) {
        err.textContent = e.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Confirmar turno';
        if (/ocup/.test(e.message)) { st.hora = null; }
      }
    });
  }

  // =================================================================== mi turno
  async function verTurno(token, mensajeNuevo) {
    const v = $('[data-vista-turno]');
    v.innerHTML = '<p class="cargando">Cargando tu turno…</p>';
    let t;
    try { t = await api(`/turno/${encodeURIComponent(token)}`); } catch (e) {
      v.innerHTML = `<div class="tarjeta-turno"><h2>No encontramos ese turno</h2><p style="margin-top:8px">${esc(e.message)}. Revisá el enlace o comunicate con la clínica.</p><p style="margin-top:20px"><a class="boton" href="index.html">Ir a la página</a></p></div>`;
      return;
    }
    const enlace = `${location.origin}${location.pathname}#t=${token}`;
    try { if (sessionStorage.getItem('dova-recien')) { sessionStorage.removeItem('dova-recien'); aviso('¡Listo! Tu turno quedó reservado.'); } } catch (_e) { /* */ }
    const estado = t.estado === 'cancelado' ? ['Cancelado', 'no'] : t.estado === 'atendido' ? ['Atendido', 'ok'] : t.estado === 'no_asistio' ? ['No asistió', 'no'] : !t.vigente ? ['Pasado', ''] : t.confirmado ? ['Confirmado', 'ok'] : ['Reservado', ''];
    const wa = linkWa(`Hola, soy ${t.nombre}. Tengo turno el ${fechaLarga(t.fecha)} a las ${t.hora}.`);
    v.innerHTML = `<div class="tarjeta-turno">
      <span class="estado ${estado[1]}">${estado[0]}</span>
      <p class="cuando">${esc(mayus(t.fechaTexto))}<br>a las ${esc(t.hora)}</p>
      <dl><dt>Paciente</dt><dd>${esc(t.nombre)}</dd><dt>Motivo</dt><dd>${esc(t.motivo || 'Consulta')}</dd><dt>Profesional</dt><dd>${esc(t.odontologo)}</dd><dt>Duración</dt><dd>${t.duracion} minutos</dd>
        ${t.lugar || (info && info.direccion) ? `<dt>Dónde</dt><dd>${esc(t.lugar || info.direccion)}</dd>` : ''}</dl>
      <div class="acciones-turno">
        ${t.vigente && !t.confirmado ? '<button type="button" class="boton" data-confirmar>Confirmar que voy</button>' : ''}
        ${t.puedeCancelar ? '<button type="button" class="boton boton-peligro" data-cancelar>Cancelar turno</button>' : ''}
        ${wa ? `<a class="boton boton-claro" href="${esc(wa)}" target="_blank" rel="noopener">Escribir a la clínica</a>` : ''}
      </div>
      ${t.vigente && !t.puedeCancelar ? `<p class="ayuda" style="margin-top:12px">Para cancelar con menos de ${t.cancelacionHoras} h de anticipación, comunicate con la clínica.</p>` : ''}
      ${t.vigente ? `<div class="enlace-guardar"><strong>Guardá este enlace</strong><p class="ayuda">Con él podés ver, confirmar o cancelar tu turno.</p>
        <input readonly value="${esc(enlace)}" aria-label="Enlace de tu turno" data-enlace />
        <div class="acciones-turno"><button type="button" class="boton boton-chico" data-copiar>Copiar enlace</button>
          <a class="boton boton-chico boton-claro" href="https://wa.me/?text=${encodeURIComponent(`Mi turno en ${info ? info.nombre : 'la clínica'}: ${fechaLarga(t.fecha)} a las ${t.hora}. ${enlace}`)}" target="_blank" rel="noopener">Mandármelo por WhatsApp</a></div></div>` : ''}
      <p style="margin-top:24px"><a href="index.html" class="boton-texto">Volver a la página</a></p>
    </div>`;
    const conf = $('[data-confirmar]', v); const canc = $('[data-cancelar]', v); const cop = $('[data-copiar]', v);
    if (conf) conf.addEventListener('click', async () => { conf.disabled = true; try { await api(`/turno/${encodeURIComponent(token)}/confirmar`, { method: 'POST' }); aviso('¡Gracias! Confirmaste tu asistencia.'); verTurno(token); } catch (e) { aviso(e.message); conf.disabled = false; } });
    if (canc) canc.addEventListener('click', async () => {
      if (canc.dataset.seguro !== '1') { canc.dataset.seguro = '1'; canc.textContent = 'Tocá de nuevo para cancelar'; return; }
      canc.disabled = true;
      try { await api(`/turno/${encodeURIComponent(token)}/cancelar`, { method: 'POST' }); aviso('Cancelaste el turno. El horario quedó libre para otra persona.'); verTurno(token); } catch (e) { aviso(e.message); canc.disabled = false; }
    });
    if (cop) cop.addEventListener('click', async () => { const i = $('[data-enlace]', v); try { await navigator.clipboard.writeText(i.value); aviso('Enlace copiado'); } catch (_e) { i.select(); aviso('Seleccioná el enlace y copialo'); } });
  }

  function verMisTurnos() {
    const l = misTurnos();
    const v = $('[data-vista-turno]');
    v.innerHTML = `<div class="tarjeta-turno"><h2>Mis turnos</h2>
      ${l.length ? `<p class="ayuda" style="margin-top:6px">Los que reservaste desde este celular o computadora.</p><div class="lista-turnos">${l.map((t) => `<a href="#t=${esc(t.token)}"><strong>${esc(mayus(fechaLarga(t.fecha)))} a las ${esc(t.hora)}</strong><br><span class="ayuda">${esc(t.motivo || 'Consulta')}</span></a>`).join('')}</div>`
        : '<p style="margin-top:8px">No hay turnos reservados desde este dispositivo. Si reservaste desde otro, usá el enlace que te quedó guardado.</p>'}
      <p style="margin-top:24px"><a class="boton" href="reservar.html">Reservar un turno</a></p></div>`;
  }

  // =================================================================== ficha (primera visita)
  const SALUD = [['alergias', '¿Tenés alguna alergia? (medicamentos, anestesia, látex…)'], ['medicacion', '¿Tomás algún medicamento?'], ['anticoagulantes', '¿Tomás anticoagulantes o aspirina?'],
    ['corazon', '¿Tenés problemas del corazón o presión alta?'], ['diabetes', '¿Tenés diabetes?'], ['enfermedades', '¿Tenés alguna otra enfermedad o tratamiento médico?'], ['embarazo', '¿Estás embarazada o puede que lo estés?']];
  function formFicha() {
    const f = $('[data-form-ficha]');
    f.innerHTML = `<fieldset class="formulario"><legend>Tus datos</legend>${camposPersona('f')}
        <div class="campo-fila"><div class="campo"><label for="f-dir">Dirección <span class="opcional">(opcional)</span></label><input id="f-dir" name="direccion" autocomplete="street-address" maxlength="300" /></div>
        <div class="campo"><label for="f-ciu">Ciudad <span class="opcional">(opcional)</span></label><input id="f-ciu" name="ciudad" autocomplete="address-level2" maxlength="100" /></div></div>
        <div class="campo-fila"><div class="campo"><label for="f-emer">Contacto de emergencia <span class="opcional">(opcional)</span></label><input id="f-emer" name="contactoEmergencia" maxlength="200" placeholder="Nombre y teléfono" /></div>
        <div class="campo"><label for="f-como">¿Cómo nos conociste? <span class="opcional">(opcional)</span></label><select id="f-como" name="comoNosConocio"><option value="">Elegí una opción</option>
          ${['Me recomendó un conocido', 'Instagram', 'Facebook', 'Google', 'Pasé por la clínica', 'Otro'].map((x) => `<option>${x}</option>`).join('')}</select></div></div></fieldset>
      <fieldset class="salud"><legend>Tu salud</legend><p class="ayuda">Nos ayuda a atenderte de forma segura. Si no sabés, dejalo en blanco y lo vemos en la consulta.</p>
        ${SALUD.map(([k, t]) => `<div class="pregunta"><span id="q-${k}">${t}</span><div class="sino" role="radiogroup" aria-labelledby="q-${k}">
          <label><input type="radio" name="s_${k}" value="si" /><span>Sí</span></label><label><input type="radio" name="s_${k}" value="no" /><span>No</span></label></div>
          <input class="detalle" name="d_${k}" maxlength="300" placeholder="¿Cuál? (opcional)" aria-label="Detalle" hidden /></div>`).join('')}</fieldset>
      <div class="campo"><label for="f-com">¿Algo más? <span class="opcional">(opcional)</span></label><textarea id="f-com" name="comentario" rows="2" maxlength="1000"></textarea></div>
      <label class="check"><input type="checkbox" name="acepta" /> Acepto que ${esc(info.nombre)} guarde estos datos en mi ficha de paciente. <a href="privacidad.html" target="_blank" rel="noopener">Ver aviso de privacidad</a></label>
      <div class="trampa" aria-hidden="true"><label>Sitio <input name="sitio" tabindex="-1" autocomplete="off" /></label></div>
      <p class="error" data-error role="alert" hidden></p>
      <div><button class="boton" type="submit">Enviar mi ficha</button></div>`;
    $$('.pregunta', f).forEach((p) => $$('input[type=radio]', p).forEach((r) => r.addEventListener('change', () => { $('.detalle', p).hidden = r.value !== 'si'; })));
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const err = $('[data-error]', f); err.hidden = true;
      const d = leer(f); const salud = {};
      for (const [k] of SALUD) { const r = d[`s_${k}`]; if (r) salud[k] = { r, d: d[`d_${k}`] || null }; delete d[`s_${k}`]; delete d[`d_${k}`]; }
      if (!f.acepta.checked) { err.textContent = 'Marcá la casilla para aceptar que guardemos tus datos'; err.hidden = false; return; }
      const btn = $('button[type=submit]', f); btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        await api('/registro', { method: 'POST', body: { ...d, acepta: true, salud } });
        f.innerHTML = `<div><h3 style="font-size:26px">¡Gracias, ${esc(d.nombre)}!</h3><p style="margin-top:8px">Recibimos tu ficha. ${info.reservasActivas ? 'Si todavía no tenés turno, podés reservarlo ahora.' : ''}</p>
          ${info.reservasActivas ? '<p style="margin-top:20px"><a class="boton" href="reservar.html">Reservar turno</a></p>' : ''}</div>`;
      } catch (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Enviar mi ficha'; }
    });
  }

  // =================================================================== consultas
  function formConsulta() {
    const f = $('[data-form-consulta]');
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const err = $('[data-error]', f); err.hidden = true;
      const d = leer(f);
      const falta = !d.nombre.trim() ? 'Escribí tu nombre' : (!d.telefono.trim() && !d.email.trim()) ? 'Dejanos un teléfono o un email para responderte' : d.mensaje.trim().length < 5 ? 'Escribí tu consulta' : null;
      if (falta) { err.textContent = falta; err.hidden = false; return; }
      const btn = $('button[type=submit]', f); btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        await api('/consulta', { method: 'POST', body: d });
        f.innerHTML = `<p><strong>Recibimos tu consulta.</strong> Te vamos a responder lo antes posible.</p>`;
      } catch (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Enviar consulta'; }
    });
  }

  // =================================================================== ingresar / crear cuenta
  function volverA() {
    const v = params.get('volver') || '';
    return /^[a-z-]+\.html([?#][\w=&%.:#-]*)?$/i.test(v) ? v : 'mi-cuenta.html';
  }
  function paginaIngresar() {
    const c = $('[data-acceso]');
    if (sesion()) { location.replace(volverA()); return; }
    if (!info.cuentasActivas) {
      c.innerHTML = `<div class="tarjeta-turno"><h1 class="acceso-titulo">Mi cuenta</h1><p style="margin-top:10px">Las cuentas online todavía no están disponibles. Mientras tanto podés <a href="reservar.html">reservar tu turno</a> sin cuenta o escribirnos desde <a href="contacto.html">Contacto</a>.</p></div>`;
      return;
    }
    const entrar = (r) => { guardarSesion({ ...r.paciente }); location.href = volverA(); };
    const claveOk = (f, m) => {
      if (f.clave.value.length < 8 || !/[A-Za-z]/.test(f.clave.value) || !/\d/.test(f.clave.value)) { m('La contraseña tiene que tener al menos 8 caracteres, con letras y números'); return false; }
      if (f.clave.value !== f.clave2.value) { m('Las dos contraseñas no coinciden'); return false; }
      return true;
    };
    const camposClave = (pref) => `<div class="campo-fila">
        <div class="campo"><label for="${pref}-c1">Elegí una contraseña</label><input id="${pref}-c1" name="clave" type="password" autocomplete="new-password" maxlength="100" required /><span class="ayuda">Al menos 8 caracteres, con letras y números.</span></div>
        <div class="campo"><label for="${pref}-c2">Repetila</label><input id="${pref}-c2" name="clave2" type="password" autocomplete="new-password" maxlength="100" required /></div>
      </div>`;
    const vista = (modo, extra = {}) => {
      if (modo === 'ingresar') {
        c.innerHTML = `<div class="tarjeta-turno acceso-caja">
          <h1 class="acceso-titulo">Ingresá a tu cuenta</h1>
          <p class="ayuda">Mirá tus turnos, lo que te queda por pagar y tus comprobantes, y pagá desde acá.</p>
          <form class="formulario" data-f-ingresar novalidate>
            <div class="campo"><label for="i-u">Cédula o email</label><input id="i-u" name="usuario" autocomplete="username" maxlength="150" required /></div>
            <div class="campo"><label for="i-c">Contraseña</label><input id="i-c" name="clave" type="password" autocomplete="current-password" maxlength="100" required /></div>
            <p class="error" data-error role="alert" hidden></p>
            <button class="boton" type="submit">Ingresar</button>
          </form>
          <div class="acceso-otros">
            <p><strong>¿Es la primera vez?</strong> Creá tu cuenta en un minuto.</p>
            <button type="button" class="boton boton-claro" data-crear>Crear mi cuenta</button>
            <p style="margin-top:18px"><strong>¿Ya sos paciente o te olvidaste la contraseña?</strong> Entrá con el código que te da la clínica.</p>
            <button type="button" class="boton-texto" data-codigo>Tengo un código de la clínica</button>
          </div></div>`;
        $('[data-crear]', c).addEventListener('click', () => vista('crear'));
        $('[data-codigo]', c).addEventListener('click', () => vista('codigo'));
        const f = $('[data-f-ingresar]', c);
        f.addEventListener('submit', async (ev) => {
          ev.preventDefault(); const err = $('[data-error]', f); err.hidden = true;
          if (!f.usuario.value.trim() || !f.clave.value) { err.textContent = 'Escribí tu cédula o email y tu contraseña'; err.hidden = false; return; }
          const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Ingresando…';
          try { entrar(await cuentaApi('/ingresar', { method: 'POST', body: { usuario: f.usuario.value, clave: f.clave.value } })); }
          catch (e) { err.textContent = e.message; err.hidden = false; b.disabled = false; b.textContent = 'Ingresar'; }
        });
      } else if (modo === 'crear') {
        c.innerHTML = `<div class="tarjeta-turno acceso-caja acceso-ancha">
          <h1 class="acceso-titulo">Creá tu cuenta</h1>
          <p class="ayuda">Para personas que todavía no se atendieron en la clínica. Si ya sos paciente, <button type="button" class="boton-texto" data-ir-codigo>entrá con el código de la clínica</button>.</p>
          <form class="formulario" data-f-crear novalidate>
            ${camposPersona('n')}
            ${camposClave('n')}
            <label class="check"><input type="checkbox" name="acepta" /> Acepto que ${esc(info.nombre)} guarde estos datos en mi ficha de paciente. <a href="privacidad.html" target="_blank" rel="noopener">Ver aviso de privacidad</a></label>
            <div class="trampa" aria-hidden="true"><label>Sitio <input name="sitio" tabindex="-1" autocomplete="off" /></label></div>
            <div class="error" data-error role="alert" hidden></div>
            <button class="boton" type="submit">Crear mi cuenta</button>
          </form>
          <p class="ayuda" style="margin-top:16px">Para ver tus pagos y comprobantes, en tu primera visita mostrá tu cédula en recepción.</p>
          <p style="margin-top:14px"><button type="button" class="boton-texto" data-volver>Ya tengo cuenta</button></p></div>`;
        $('[data-volver]', c).addEventListener('click', () => vista('ingresar'));
        $('[data-ir-codigo]', c).addEventListener('click', () => vista('codigo'));
        const f = $('[data-f-crear]', c);
        f.addEventListener('submit', async (ev) => {
          ev.preventDefault(); const err = $('[data-error]', f); err.hidden = true;
          const m = (t, html) => { if (html) err.innerHTML = html; else err.textContent = t; err.hidden = false; };
          const d = leer(f);
          const falta = !d.nombre.trim() ? 'Escribí tu nombre' : !d.apellido.trim() ? 'Escribí tu apellido' : d.ci.replace(/\D/g, '').length < 4 ? 'Escribí tu número de cédula'
            : d.telefono.replace(/\D/g, '').length < 6 ? 'Escribí tu celular o WhatsApp' : d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim()) ? 'El email no es válido' : null;
          if (falta) return m(falta);
          if (!claveOk(f, m)) return;
          if (!f.acepta.checked) return m('Marcá la casilla para aceptar que guardemos tus datos');
          const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Creando…';
          try {
            const rr = await cuentaApi('/registro', { method: 'POST', body: { ...d, email: d.email.trim(), acepta: true } });
            if (rr && rr.pendiente) {
              // Sin confirmar si la cédula ya era paciente: la clínica manda el código.
              b.disabled = false; b.textContent = 'Crear mi cuenta';
              m('', `<p class="ok-msg">${esc(rr.mensaje)}</p><p style="margin-top:10px"><button type="button" class="boton boton-chico" data-ya-tengo>Ya tengo el código</button></p>`);
              const y0 = $('[data-ya-tengo]', err); if (y0) y0.addEventListener('click', () => vista('codigo', { ci: d.ci.trim(), telefono: d.telefono.trim() }));
              return;
            }
            entrar(rr);
          }
          catch (e) {
            b.disabled = false; b.textContent = 'Crear mi cuenta';
            if (e.codigo === 'YA_PACIENTE') {
              m('', `<p>Ya estás registrado en la clínica con esa cédula. Para entrar necesitás un código que te da la clínica.</p><p style="margin-top:10px;display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="boton boton-chico" data-pedir-ya>Pedir mi código</button> <button type="button" class="boton boton-chico boton-claro" data-ya-tengo>Ya tengo el código</button></p>`);
              $('[data-pedir-ya]', err).addEventListener('click', async (ev2) => {
                const bb = ev2.currentTarget; bb.disabled = true; bb.textContent = 'Enviando…';
                try { const r = await cuentaApi('/pedir-codigo', { method: 'POST', body: { ci: d.ci.trim(), telefono: d.telefono.trim() } }); m('', `<p class="ok-msg">${esc(r.mensaje)}</p><p style="margin-top:10px"><button type="button" class="boton boton-chico" data-ya-tengo>Ya tengo el código</button></p>`); }
                catch (e3) { m(e3.message); }
                const y2 = $('[data-ya-tengo]', err); if (y2) y2.addEventListener('click', () => vista('codigo', { ci: d.ci.trim() }));
              });
            } else m(e.message);
            const y = $('[data-ya-tengo]', err); if (y) y.addEventListener('click', () => vista('codigo', { ci: d.ci.trim(), telefono: d.telefono.trim() }));
          }
        });
      } else {
        c.innerHTML = `<div class="tarjeta-turno acceso-caja">
          <h1 class="acceso-titulo">Entrar con el código</h1>
          <p class="ayuda">Si ya sos paciente de la clínica (o te olvidaste la contraseña), entrá con el código de 6 números que te da la clínica. Vale por 48 horas.</p>
          <details class="pedir-codigo" ${extra.ci ? '' : 'open'}><summary>¿Todavía no tenés el código? Pedilo acá</summary>
            <form class="formulario" data-f-pedir novalidate>
              <div class="campo-fila">
                <div class="campo"><label for="p-ci">Tu cédula</label><input id="p-ci" name="ci" inputmode="numeric" maxlength="20" autocomplete="off" value="${esc(extra.ci || '')}" /></div>
                <div class="campo"><label for="p-tel">Tu celular o WhatsApp</label><input id="p-tel" name="telefono" type="tel" maxlength="60" placeholder="0981 123 456" value="${esc(extra.telefono || '')}" /></div>
              </div>
              <div class="trampa" aria-hidden="true"><label>Sitio <input name="sitio" tabindex="-1" autocomplete="off" /></label></div>
              <p class="error" data-error role="alert" hidden></p>
              <p class="ok-msg" data-ok role="status" hidden></p>
              <button class="boton boton-claro" type="submit">Pedir mi código</button>
            </form>
          </details>
          <form class="formulario" data-f-activar novalidate>
            <div class="campo"><label for="a-ci">Cédula</label><input id="a-ci" name="ci" inputmode="numeric" maxlength="20" autocomplete="off" required value="${esc(extra.ci || '')}" /></div>
            <div class="campo"><label for="a-cod">Código de 6 números</label><input id="a-cod" name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="codigo" required /></div>
            ${camposClave('a')}
            <p class="error" data-error role="alert" hidden></p>
            <button class="boton" type="submit">Listo, entrar</button>
          </form>
          <p style="margin-top:14px"><button type="button" class="boton-texto" data-volver>Volver</button></p></div>`;
        $('[data-volver]', c).addEventListener('click', () => vista('ingresar'));
        const fp = $('[data-f-pedir]', c);
        fp.addEventListener('submit', async (ev) => {
          ev.preventDefault(); const err = $('[data-error]', fp); const ok = $('[data-ok]', fp); err.hidden = true; ok.hidden = true;
          if (fp.ci.value.replace(/\D/g, '').length < 4) { err.textContent = 'Escribí tu número de cédula'; err.hidden = false; return; }
          if (fp.telefono.value.replace(/\D/g, '').length < 6) { err.textContent = 'Escribí tu celular o WhatsApp: ahí te mandamos el código'; err.hidden = false; return; }
          const b = $('button[type=submit]', fp); b.disabled = true; b.textContent = 'Enviando…';
          try {
            const r = await cuentaApi('/pedir-codigo', { method: 'POST', body: { ci: fp.ci.value.trim(), telefono: fp.telefono.value.trim(), sitio: fp.sitio.value } });
            ok.textContent = r.mensaje; ok.hidden = false; b.textContent = 'Pedido enviado';
            const ci = $('#a-ci', c); if (ci && !ci.value) ci.value = fp.ci.value.trim();
          } catch (e2) { err.textContent = e2.message; err.hidden = false; b.disabled = false; b.textContent = 'Pedir mi código'; }
        });
        const f = $('[data-f-activar]', c);
        f.addEventListener('submit', async (ev) => {
          ev.preventDefault(); const err = $('[data-error]', f); err.hidden = true;
          const m = (t) => { err.textContent = t; err.hidden = false; };
          if (f.ci.value.replace(/\D/g, '').length < 4) return m('Escribí tu número de cédula');
          if (!/^\d{6}$/.test(f.codigo.value.trim())) return m('Escribí los 6 números del código');
          if (!claveOk(f, m)) return;
          const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Guardando…';
          try { entrar(await cuentaApi('/activar', { method: 'POST', body: { ci: f.ci.value.trim(), codigo: f.codigo.value.trim(), clave: f.clave.value } })); }
          catch (e) { m(e.message); b.disabled = false; b.textContent = 'Listo, entrar'; }
        });
      }
      const primero = extra.ci ? $('#a-cod', c) : $('input', c); if (primero) primero.focus();
    };
    const modo = params.get('modo');
    vista(modo === 'crear' ? 'crear' : modo === 'codigo' ? 'codigo' : 'ingresar');
  }

  // =================================================================== mi cuenta
  const ESTADO_PAGO = { pendiente: ['En revisión', ''], aprobado: ['Confirmado', 'ok'], rechazado: ['No confirmado', 'no'] };
  const fechaCorta = (f) => new Intl.DateTimeFormat('es-PY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${String(f).slice(0, 10)}T12:00:00Z`));
  async function paginaCuenta() {
    const c = $('[data-cuenta]'); const ses = sesion();
    if (!ses) { location.replace(`ingresar.html?volver=${encodeURIComponent('mi-cuenta.html' + location.hash)}`); return; }
    const SECC = [['turnos', 'Turnos'], ['salud', 'Tratamiento'], ['pagos', 'Pagos'], ['comprobantes', 'Comprobantes'], ['datos', 'Mis datos']];
    const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'America/Asuncion' }).format(new Date()));
    const saludo = h < 12 ? 'Buen día' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
    c.innerHTML = `<div class="cuenta-cab"><div><p class="cuenta-saludo">${saludo},</p><h1>${esc(String(ses.nombre || '').split(' ')[0] || 'bienvenido')}</h1>
        <p class="cuenta-sub">Acá tenés tus turnos, tu tratamiento y tus pagos.</p></div>
        <button type="button" class="boton-texto cuenta-salir" data-salir>Cerrar sesión</button></div>
      <div class="cuenta-inicio" data-resumen></div>
      <nav class="cuenta-tabs" aria-label="Mi cuenta">${SECC.map(([k, t]) => `<a href="#${k}" data-tab="${k}">${t}</a>`).join('')}</nav>
      <div class="cuenta-panel" data-panel aria-live="polite"></div>`;
    $('[data-salir]', c).addEventListener('click', async () => { try { await cuentaApi('/salir', { method: 'POST' }); } catch (_e) { /* igual se cierra acá */ } cerrarSesion(); location.href = 'index.html'; });
    try { if (sessionStorage.getItem('dova-recien')) { sessionStorage.removeItem('dova-recien'); aviso('¡Listo! Tu turno quedó reservado.'); } } catch (_e) { /* */ }
    const mostrar = async () => {
      const k = (location.hash.slice(1) || 'turnos'); const sec = SECC.some(([x]) => x === k) ? k : 'turnos';
      $$('[data-tab]', c).forEach((a) => { if (a.dataset.tab === sec) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
      const p = $('[data-panel]', c); p.innerHTML = '<p class="cargando">Cargando…</p>';
      try { await ({ turnos: panelTurnos, salud: panelSalud, pagos: panelPagos, comprobantes: panelComprobantes, datos: panelDatos })[sec](p); }
      catch (e) { p.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
    };
    // En el celular, al tocar una pestaña (o "Ver y pagar") se baja hasta la sección elegida.
    window.addEventListener('hashchange', async () => { await mostrar(); if (window.innerWidth <= 760) { const n = $('.cuenta-tabs', c); if (n) n.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
    resumenCuenta();
    mostrar();
  }
  // Íconos de línea (sin emojis) para las tarjetas del resumen.
  const ICO = {
    turno: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    pago: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
    trat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l4 1.5L12 4l2 1.5L18 4l1.5 5-2.5 6-1.5 5h-2l-1.5-5-1.5 5h-2L7 15 4.5 9z"/></svg>',
  };
  const tarjeta = (ico, etiqueta, cuerpo, pie, clase = '') => `<article class="tarjeta-res ${clase}"><div class="tr-cab"><span class="tr-ico">${ICO[ico]}</span><span class="tr-et">${etiqueta}</span></div><div class="tr-cuerpo">${cuerpo}</div>${pie ? `<div class="tr-pie">${pie}</div>` : ''}</article>`;
  async function resumenCuenta() {
    const r = $('[data-resumen]'); if (!r) return;
    const [t, e, d] = await Promise.all([cuentaApi('/turnos').catch(() => null), cuentaApi('/estado').catch(() => null), cuentaApi('/clinico').catch(() => null)]);
    const tarjetas = [];
    // Próximo turno
    const prox = t && t.proximos[0];
    tarjetas.push(prox
      ? tarjeta('turno', 'Tu próximo turno', `<strong class="tr-grande">${esc(mayus(fechaLarga(prox.fecha)))}</strong><span>${esc(prox.hora)} h${prox.odontologo ? ` · ${esc(prox.odontologo)}` : ''}</span>`,
        prox.confirmado ? '<span class="estado ok">Confirmaste que venís</span>' : `<button type="button" class="boton boton-chico" data-conf-res="${prox.id}">Confirmar que voy</button>`)
      : tarjeta('turno', 'Tu próximo turno', '<strong class="tr-grande">No tenés turnos reservados</strong><span>Elegí el día y el horario que te queden bien.</span>', '<a class="boton boton-chico" href="reservar.html">Reservar turno</a>'));
    // Pagos
    if (e && e.sinVerificar) tarjetas.push(tarjeta('pago', 'Tus pagos', `<span>${esc(SIN_VERIFICAR)}</span>`, ''));
    else if (e) {
      const debe = e.resumen.pendiente > 0;
      tarjetas.push(debe
        ? tarjeta('pago', 'Te queda por pagar', `<strong class="tr-grande">${gs(e.resumen.pendiente)}</strong>${e.resumen.cuotasVencidas ? `<span class="tr-alerta">${e.resumen.cuotasVencidas} cuota${e.resumen.cuotasVencidas === 1 ? '' : 's'} vencida${e.resumen.cuotasVencidas === 1 ? '' : 's'}</span>` : '<span>Podés pagar desde acá o en la clínica.</span>'}${e.resumen.enRevision ? `<span>${gs(e.resumen.enRevision)} en revisión</span>` : ''}`,
          '<a class="boton boton-chico boton-claro" href="#pagos">Ver y pagar</a>', e.resumen.cuotasVencidas ? 'alerta' : '')
        : tarjeta('pago', 'Tus pagos', `<strong class="tr-grande">Estás al día</strong><span>No tenés pagos pendientes.${e.resumen.enRevision ? ` ${gs(e.resumen.enRevision)} en revisión.` : ''}</span>`, '<a class="tr-link" href="#comprobantes">Ver mis comprobantes</a>', 'ok'));
    }
    // Tratamiento
    if (d) {
      const act = d.tratamientos.filter((x) => x.estado !== 'finalizado');
      const ctrl = d.controles[0];
      if (act.length) {
        const x = act[0]; const tot = Number(x.sesiones_totales) || 0; const hechas = Number(x.sesiones_realizadas) || 0;
        tarjetas.push(tarjeta('trat', 'Tu tratamiento', `<strong class="tr-grande">${esc(x.nombre)}</strong>${tot > 1 ? `<span>Sesión ${hechas} de ${tot}</span><span class="progreso" role="progressbar" aria-valuemin="0" aria-valuemax="${tot}" aria-valuenow="${hechas}"><span style="width:${Math.round((hechas / tot) * 100)}%"></span></span>` : `<span>${esc(EST_PLAN[x.estado] || '')}</span>`}${act.length > 1 ? `<span>y ${act.length - 1} más</span>` : ''}`,
          '<a class="tr-link" href="#salud">Ver mi tratamiento</a>'));
      } else if (ctrl) {
        tarjetas.push(tarjeta('trat', 'Tu próximo control', `<strong class="tr-grande">${esc(ctrl.nombre)}</strong><span${ctrl.vencido ? ' class="tr-alerta"' : ''}>${ctrl.vencido ? `Te correspondía el ${esc(fechaCorta(ctrl.fecha))}` : `Para el ${esc(fechaCorta(ctrl.fecha))}`}</span>`, '<a class="boton boton-chico boton-claro" href="reservar.html">Reservar</a>'));
      } else {
        tarjetas.push(tarjeta('trat', 'Tu tratamiento', '<strong class="tr-grande">Nada en curso</strong><span>Cuando empieces un tratamiento, vas a ver acá cómo avanza.</span>', '<a class="tr-link" href="#salud">Ver recetas y estudios</a>'));
      }
    }
    r.innerHTML = tarjetas.join('');
    $$('[data-conf-res]', r).forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await cuentaApi(`/turnos/${b.dataset.confRes}/confirmar`, { method: 'POST' }); aviso('¡Gracias! Confirmaste tu asistencia.'); resumenCuenta(); if (location.hash === '' || location.hash === '#turnos') window.dispatchEvent(new HashChangeEvent('hashchange')); } catch (ex) { aviso(ex.message); b.disabled = false; }
    }));
  }

  async function panelTurnos(p) {
    const t = await cuentaApi('/turnos');
    const MES = (f) => new Intl.DateTimeFormat('es-PY', { month: 'short', timeZone: 'UTC' }).format(new Date(`${String(f).slice(0, 10)}T12:00:00Z`)).replace('.', '');
    const DIA = (f) => Number(String(f).slice(8, 10));
    const tarjeta = (x) => `<li class="turno-item turno-prox">
        <div class="turno-fecha" aria-hidden="true"><strong>${DIA(x.fecha)}</strong><span>${esc(MES(x.fecha))}</span></div>
        <div class="turno-info"><strong>${esc(mayus(fechaLarga(x.fecha)))}, ${esc(x.hora)} h</strong><span class="ayuda">${esc(x.motivo || 'Consulta')}${x.lugar ? ` en ${esc(x.lugar)}` : ''}${x.odontologo ? ` con ${esc(x.odontologo)}` : ''}</span></div>
        <div class="turno-acc">${x.confirmado ? '<span class="estado ok">Confirmado</span>' : `<button type="button" class="boton boton-chico" data-conf="${x.id}">Confirmar que voy</button>`}
          ${x.puedeCancelar ? `<button type="button" class="boton-texto boton-texto-peligro" data-canc="${x.id}">Cancelar</button>` : ''}</div></li>`;
    const ESTADO_T = { atendido: ['Atendido', 'ok'], cancelado: ['Cancelado', 'gris'], no_asistio: ['No asististe', 'gris'], reprogramado: ['Reprogramado', 'gris'] };
    const fila = (x) => { const e = ESTADO_T[x.estado] || [x.vigente ? '' : 'Pasado', 'gris']; return `<li><span>${esc(fechaCorta(x.fecha))} · ${esc(x.hora)}</span><span>${esc(x.motivo || 'Consulta')}</span>${e[0] ? `<span class="estado ${e[1]}">${esc(e[0])}</span>` : ''}</li>`; };
    const VISIBLES = 5;
    p.innerHTML = `<div class="panel-cab"><h2>Próximos turnos</h2><a class="boton boton-chico" href="reservar.html">Reservar turno</a></div>
      ${t.proximos.length ? `<ul class="lista-cuenta">${t.proximos.map(tarjeta).join('')}</ul>` : '<div class="vacio vacio-caja"><p>No tenés turnos reservados.</p><a class="boton boton-chico" href="reservar.html">Reservar un turno</a></div>'}
      ${t.proximos.some((x) => !x.puedeCancelar) ? `<p class="ayuda" style="margin-top:8px">Online se puede cancelar hasta ${t.cancelacionHoras} h antes. Si falta menos, escribinos.</p>` : ''}
      <h2 class="panel-sub">Turnos anteriores</h2>
      ${t.anteriores.length ? `<ul class="lista-cuenta lista-simple">${t.anteriores.slice(0, VISIBLES).map(fila).join('')}</ul>
        ${t.anteriores.length > VISIBLES ? `<details class="cuotas-mas"><summary>Ver todos (${t.anteriores.length})</summary><ul class="lista-cuenta lista-simple">${t.anteriores.slice(VISIBLES).map(fila).join('')}</ul></details>` : ''}` : '<p class="vacio">Todavía no hay turnos anteriores.</p>'}`;
    $$('[data-conf]', p).forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { await cuentaApi(`/turnos/${b.dataset.conf}/confirmar`, { method: 'POST' }); aviso('¡Gracias! Confirmaste tu asistencia.'); panelTurnos(p); resumenCuenta(); } catch (e) { aviso(e.message); b.disabled = false; } }));
    $$('[data-canc]', p).forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = 'Tocá de nuevo para cancelar'; return; }
      b.disabled = true; try { await cuentaApi(`/turnos/${b.dataset.canc}/cancelar`, { method: 'POST' }); aviso('Cancelaste el turno.'); panelTurnos(p); resumenCuenta(); } catch (e) { aviso(e.message); b.disabled = false; }
    }));
  }

  const SIN_VERIFICAR = 'Ya podés reservar y ver tus turnos. Para ver tus pagos y comprobantes y pagar desde acá, mostrá tu cédula en recepción en tu próxima visita.';
  const panelSinVerificar = (p, titulo) => { p.innerHTML = `<h2>${titulo}</h2><p class="vacio">${esc(SIN_VERIFICAR)}</p>`; };
  // Los renglones que no son cuotas, iguales en el portal y en Mi pago.
  const quitarAtencion = (t) => t.replace(/^Atención del [0-9/]+: /, '');
  const deudaPresupuesto = (x) => ({ tipo: 'presupuesto', id: x.id, titulo: x.enCuotas ? `Entrega del presupuesto del ${fechaCorta(x.fecha)}` : `Presupuesto del ${fechaCorta(x.fecha)}`, detalle: x.enCuotas ? 'Lo que no entra en las cuotas' : `Total ${gs(x.total)} · pagado ${gs(x.pagado)}`, monto: x.pendiente, aCuenta: true, sinOnline: true, enRevision: !!x.enRevision });
  const deudaACuenta = (a) => { const solo = a.lista.every((x) => x.tipo === 'atencion'); return { tipo: 'atenciones', titulo: solo ? (a.lista.length > 1 ? 'Atenciones' : 'Atención') : a.lista.length > 1 ? 'Otros saldos' : quitarAtencion(a.lista[0].detalle), detalle: a.lista.slice(0, 3).map((x) => `${fechaCorta(x.fecha)}: ${quitarAtencion(x.detalle)}`).join(' · ') + (a.lista.length > 3 ? ' · …' : ''), monto: a.pendiente, aCuenta: true, sinOnline: true, enRevision: !!a.enRevision }; };
  const aFavorHtml = (n, hayDeuda) => (n > 0 ? `<p class="total-pago">Tenés <strong>${gs(n)}</strong> a favor en la clínica${hayDeuda ? ': avisá para descontarlo de lo que falta' : ''}.</p>` : '');
  async function panelPagos(p) {
    const e = await cuentaApi('/estado');
    if (e.sinVerificar) return panelSinVerificar(p, 'Pagos');
    const deudas = [
      ...e.cuotas.map((q) => ({ tipo: 'cuota', id: q.id, titulo: `Cuota ${q.numero} de ${q.cantidad_cuotas}`, detalle: `Vence el ${fechaCorta(q.vencimiento)}`, monto: q.monto, vencida: q.vencida, enRevision: e.enviados.some((x) => x.cuota_id === q.id && x.estado === 'pendiente') })),
      ...e.presupuestos.filter((x) => x.estado === 'aceptado' && x.pendiente > 0).map(deudaPresupuesto),
      ...(e.atenciones && e.atenciones.pendiente > 0 ? [deudaACuenta(e.atenciones)] : []),
    ];
    // Cuotas: se muestran las vencidas y la próxima de cada plan; las demás quedan plegadas.
    const yaPlan = new Set();
    const visible = deudas.map((d) => {
      if (d.tipo !== 'cuota') return true;
      const q = e.cuotas.find((x) => x.id === d.id);
      if (d.vencida) { yaPlan.add(q.plan_id); return true; }
      if (yaPlan.has(q.plan_id)) return false;
      yaPlan.add(q.plan_id); return true;
    });
    const item = (d, i) => `<li class="turno-item ${d.vencida ? 'vencida' : ''}"><div><strong>${esc(d.titulo)}</strong><br><span class="ayuda">${esc(d.detalle)}${d.vencida ? ' · vencida' : ''}</span></div>
          <div class="turno-acc"><strong class="monto">${d.aCuenta ? 'Falta ' : ''}${gs(d.monto)}</strong>${!e.pagosActivos ? '' : d.enRevision ? '<span class="estado">En revisión</span>' : `<button type="button" class="boton boton-chico" data-pagar="${i}">Pagar</button>`}</div></li>`;
    const ocultas = deudas.map((d, i) => (visible[i] ? '' : item(d, i))).filter(Boolean);
    p.innerHTML = `<h2>Lo que te queda por pagar</h2>
      ${deudas.length ? `<ul class="lista-cuenta">${deudas.map((d, i) => (visible[i] ? item(d, i) : '')).join('')}</ul>
        ${ocultas.length ? `<details class="cuotas-mas"><summary>Ver las cuotas que vienen después (${ocultas.length})</summary><ul class="lista-cuenta">${ocultas.join('')}</ul></details>` : ''}`
        : '<p class="vacio">No tenés pagos pendientes.</p>'}
      ${aFavorHtml(e.resumen.aFavor, deudas.length)}
      ${!e.pagosActivos ? '<p class="ayuda">Los pagos online no están activos. Podés pagar en la clínica.</p>' : `<p style="margin-top:12px"><button type="button" class="boton-texto" data-pagar="libre">Hacer otro pago (seña o a cuenta)</button></p>`}
      <div data-form-pago></div>
      <h2 class="panel-sub">Pagos que enviaste</h2>
      ${e.enviados.length ? `<ul class="lista-cuenta lista-simple">${e.enviados.map((x) => `<li><span>${esc(fechaCorta(x.creado_en))}</span><span><strong>${gs(x.monto)}</strong> · ${x.metodo === 'qr' ? 'QR' : 'Transferencia'}</span>
          <span class="estado ${ESTADO_PAGO[x.estado][1]}">${ESTADO_PAGO[x.estado][0]}</span>${x.motivo_rechazo ? `<span class="motivo">Motivo: ${esc(x.motivo_rechazo)}</span>` : ''}</li>`).join('')}</ul>`
        : '<p class="vacio">Todavía no enviaste pagos desde la web.</p>'}`;
    $$('[data-pagar]', p).forEach((b) => b.addEventListener('click', () => formPago($('[data-form-pago]', p), e, b.dataset.pagar === 'libre' ? null : deudas[Number(b.dataset.pagar)], () => { panelPagos(p); resumenCuenta(); })));
  }

  function formPago(cont, e, deuda, listo, enviar = (fd) => cuentaApi('/pagos', { method: 'POST', form: fd })) {
    const d = e.datosPago || {};
    const dato = (t, v) => (v ? `<div><dt>${t}</dt><dd>${esc(v)} <button type="button" class="copiar" data-copiar="${esc(v)}" aria-label="Copiar ${t}">Copiar</button></dd></div>` : '');
    cont.innerHTML = `<form class="formulario pago-form" data-f-pago novalidate>
        <h3>${deuda ? `Pagar ${esc(deuda.titulo.toLowerCase())}` : 'Hacer un pago'}</h3>
        <ol class="pago-pasos">
          <li><strong>Pagá</strong> por transferencia o con el QR.
            <div class="datos-banco"><dl>${dato('Banco', d.banco)}${dato('Titular', d.titular)}${dato('Cuenta', d.cuenta)}${dato('RUC / C.I.', d.documento)}${dato('Alias', d.alias)}</dl>
              ${d.tieneQr ? `<img class="qr" src="${deClinica(`${API}/qr`, d.clinica || CLINICA)}" alt="QR para pagar" />` : ''}</div>
            ${d.instrucciones ? `<p class="ayuda">${esc(d.instrucciones)}</p>` : ''}</li>
          <li><strong>Mandanos el comprobante</strong> (captura o PDF).</li>
        </ol>
        <fieldset class="metodos"><legend class="sr">Cómo pagaste</legend>
          <label class="opcion-chica"><input type="radio" name="metodo" value="transferencia" checked /> Transferencia</label>
          ${d.tieneQr ? '<label class="opcion-chica"><input type="radio" name="metodo" value="qr" /> QR</label>' : ''}</fieldset>
        <div class="campo-fila">
          <div class="campo"><label for="p-monto">Monto pagado (Gs.)</label><input id="p-monto" name="monto" inputmode="numeric" value="${deuda ? Math.round(deuda.monto) : ''}" ${deuda && deuda.tipo === 'cuota' ? 'readonly' : ''} required /></div>
          <div class="campo"><label for="p-ref">N.º de operación <span class="opcional">(opcional)</span></label><input id="p-ref" name="referencia" maxlength="100" /></div>
        </div>
        <div class="campo"><label for="p-comp">Comprobante</label><input id="p-comp" name="comprobante" type="file" accept="image/*,application/pdf" required /><span class="ayuda">Foto o PDF, hasta 5 MB.</span></div>
        <div class="campo"><label for="p-nota">Nota <span class="opcional">(opcional)</span></label><input id="p-nota" name="nota" maxlength="500" /></div>
        <p class="error" data-error role="alert" hidden></p>
        <div class="reserva-pie"><button type="button" class="boton-texto" data-cancelar-pago>Cancelar</button><button class="boton" type="submit">Enviar comprobante</button></div>
        <p class="ayuda">La clínica revisa el comprobante y te avisa por email cuando el pago queda confirmado.</p>
      </form>`;
    cont.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $$('[data-copiar]', cont).forEach((b) => b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(b.dataset.copiar); aviso('Copiado'); } catch (_e) { aviso(b.dataset.copiar); } }));
    $('[data-cancelar-pago]', cont).addEventListener('click', () => { cont.innerHTML = ''; });
    const f = $('[data-f-pago]', cont);
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const err = $('[data-error]', f); err.hidden = true;
      const m = (t) => { err.textContent = t; err.hidden = false; };
      const monto = Number(String(f.monto.value).replace(/\D/g, ''));
      const arch = f.comprobante.files[0];
      if (!(monto > 0)) return m('Escribí el monto que pagaste');
      if (!arch) return m('Adjuntá el comprobante');
      if (arch.size > 5 * 1024 * 1024) return m('El archivo pesa más de 5 MB. Probá con una captura de pantalla.');
      const fd = new FormData();
      fd.append('metodo', f.metodo.value); fd.append('monto', String(monto)); fd.append('referencia', f.referencia.value); fd.append('nota', f.nota.value);
      if (deuda && deuda.tipo === 'cuota') fd.append('cuotaId', deuda.id);
      if (deuda && deuda.tipo === 'presupuesto') fd.append('presupuestoId', deuda.id);
      fd.append('comprobante', arch);
      const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Enviando…';
      try { await enviar(fd); aviso('¡Recibimos tu comprobante! Te avisamos cuando lo confirmemos.'); listo(); }
      catch (e2) { m(e2.message); b.disabled = false; b.textContent = 'Enviar comprobante'; }
    });
  }

  // ---- Enlaces de los mensajes automáticos (turno liberado, control, encuesta) ----
  async function apiAviso(ruta, { method = 'GET', body } = {}) {
    let r;
    try { r = await fetch(`${API}/aviso/${ruta}`, { method, headers: body ? { ...CAB, 'Content-Type': 'application/json' } : CAB, body: body ? JSON.stringify(body) : undefined }); }
    catch (_e) { throw new Error('No hay conexión. Revisá tu internet y probá de nuevo.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || 'No se pudo completar. Probá de nuevo en unos minutos.');
    return j;
  }
  const tokenDe = (letra) => { const m = location.hash.match(new RegExp(`^#${letra}=([\\w-]{20,100})$`)); return m ? m[1] : null; };
  const tarjetaError = (v, titulo, msg) => { v.innerHTML = `<div class="tarjeta-turno"><h2>${esc(titulo)}</h2><p style="margin-top:8px">${esc(msg)}</p><p style="margin-top:20px"><a class="boton" href="index.html">Ir a la página</a></p></div>`; };

  async function paginaOferta() {
    const v = $('[data-vista-oferta]'); const token = tokenDe('t');
    if (!token) { tarjetaError(v, 'Falta el enlace', 'Abrí esta página desde el enlace que te mandamos por WhatsApp.'); return; }
    let a;
    try { a = await apiAviso(encodeURIComponent(token)); } catch (e) { tarjetaError(v, 'No pudimos abrir el enlace', e.message); return; }
    if (a.tipo !== 'oferta') { tarjetaError(v, 'Enlace equivocado', 'Este enlace no es de un turno liberado.'); return; }
    v.innerHTML = `<div class="tarjeta-turno">
      <span class="estado ${a.disponible ? 'ok' : 'no'}">${a.disponible ? 'Disponible' : 'Ya no está disponible'}</span>
      <p class="saludo-pago" style="margin-top:12px">Hola, ${esc(a.nombre)}</p>
      <p>Se liberó este turno y estás en nuestra lista de espera:</p>
      <p class="cuando">${esc(mayus(a.fechaTexto))}<br>a las ${esc(a.hora)}</p>
      <dl><dt>Profesional</dt><dd>${esc(a.odontologo)}</dd><dt>Duración</dt><dd>${a.duracion} minutos</dd>${a.lugar || (info && info.direccion) ? `<dt>Dónde</dt><dd>${esc(a.lugar || info.direccion)}</dd>` : ''}</dl>
      <div class="acciones-turno">${a.disponible ? '<button type="button" class="boton" data-tomar>Quiero este turno</button>' : ''}<a href="index.html" class="boton-texto">Ir a la página</a></div>
      ${a.disponible ? '<p class="ayuda" style="margin-top:12px">Es para el primero que lo confirme.</p>' : '<p class="ayuda" style="margin-top:12px">Otra persona lo tomó primero o ya pasó la fecha. Te avisamos cuando se libere otro.</p>'}
    </div>`;
    const b = $('[data-tomar]', v);
    if (b) b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = 'Reservando…';
      try {
        const r = await apiAviso(`${encodeURIComponent(token)}/tomar`, { method: 'POST' });
        guardarTurno({ token: r.token, fecha: a.fecha, hora: a.hora, motivo: 'Turno' });
        try { sessionStorage.setItem('dova-recien', '1'); } catch (_e) { /* */ }
        location.href = `mi-turno.html#t=${r.token}`;
      } catch (e) { aviso(e.message); paginaOferta(); }
    });
  }

  // Indicaciones después del tratamiento (enlace del mensaje).
  async function paginaIndicaciones() {
    const v = $('[data-vista-indicaciones]'); const token = tokenDe('t');
    if (!token) { tarjetaError(v, 'Falta el enlace', 'Abrí esta página desde el enlace que te mandamos por WhatsApp.'); return; }
    let a;
    try { a = await apiAviso(encodeURIComponent(token)); } catch (e) { tarjetaError(v, 'No pudimos abrir el enlace', e.message); return; }
    if (a.tipo !== 'indicaciones') { tarjetaError(v, 'Enlace equivocado', 'Este enlace no es de indicaciones.'); return; }
    const parrafos = String(a.indicaciones || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
    const tel = a.telefonoClinica || (info && info.telefono) || '';
    v.innerHTML = `<div class="tarjeta-turno">
      <p class="saludo-pago">Hola, ${esc(a.nombre)}</p>
      <h2 style="margin-top:8px">Cuidados después de tu ${esc(String(a.tratamiento || 'tratamiento').toLowerCase())}</h2>
      ${a.odontologo ? `<p class="ayuda">Atención${a.fecha ? ` del ${esc(fechaCorta(a.fecha))}` : ''} con ${esc(a.odontologo)}.</p>` : ''}
      <ul class="lista-indicaciones">${parrafos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="ayuda" style="margin-top:16px">Si tenés dudas o algo no anda bien, comunicate con ${esc(a.clinica)}${tel ? ` al <a href="tel:${esc(String(tel).replace(/[^\d+]/g, ''))}">${esc(tel)}</a>` : ''}.</p>
      <div class="acciones-turno"><button type="button" class="boton-texto" data-imprimir-ind>Imprimir</button><a href="index.html" class="boton-texto">Ir a la página</a></div>
    </div>`;
    $('[data-imprimir-ind]', v).addEventListener('click', () => window.print());
  }

  async function paginaEncuesta() {
    const v = $('[data-vista-encuesta]'); const token = tokenDe('t');
    if (!token) { tarjetaError(v, 'Falta el enlace', 'Abrí esta página desde el enlace que te mandamos por WhatsApp.'); return; }
    let a;
    try { a = await apiAviso(encodeURIComponent(token)); } catch (e) { tarjetaError(v, 'No pudimos abrir el enlace', e.message); return; }
    if (a.tipo !== 'encuesta') { tarjetaError(v, 'Enlace equivocado', 'Este enlace no es de una encuesta.'); return; }
    if (a.respondida) { v.innerHTML = '<div class="tarjeta-turno"><h2>¡Gracias!</h2><p style="margin-top:8px">Ya recibimos tu respuesta.</p></div>'; return; }
    v.innerHTML = `<div class="tarjeta-turno">
      <p class="saludo-pago">Hola, ${esc(a.nombre)}</p>
      <h2 style="margin-top:8px">Del 0 al 10, ¿qué tan probable es que nos recomiendes a un familiar o amigo?</h2>
      ${a.odontologo ? `<p class="ayuda">Sobre tu atención${a.fecha ? ` del ${esc(fechaCorta(a.fecha))}` : ''} con ${esc(a.odontologo)}.</p>` : ''}
      <div class="nps" role="radiogroup" aria-label="Puntaje del 0 al 10">${Array.from({ length: 11 }, (_, i) => `<button type="button" class="nps-n" role="radio" aria-checked="false" data-n="${i}">${i}</button>`).join('')}</div>
      <div class="nps-ref"><span>Nada probable</span><span>Muy probable</span></div>
      <div class="campo" style="margin-top:16px"><label for="enc-com">¿Querés contarnos algo? <span class="opcional">(opcional)</span></label><textarea id="enc-com" rows="3" maxlength="1000"></textarea></div>
      <p class="error" data-error role="alert" hidden></p>
      <div class="acciones-turno"><button type="button" class="boton" data-enviar disabled>Enviar</button></div>
    </div>`;
    let n = null;
    $$('[data-n]', v).forEach((b) => b.addEventListener('click', () => {
      n = Number(b.dataset.n);
      $$('[data-n]', v).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      $('[data-enviar]', v).disabled = false;
    }));
    $('[data-enviar]', v).addEventListener('click', async (ev) => {
      const b = ev.currentTarget; b.disabled = true; b.textContent = 'Enviando…';
      try {
        const r = await apiAviso(`${encodeURIComponent(token)}/encuesta`, { method: 'POST', body: { nps: n, comentario: $('#enc-com', v).value } });
        v.innerHTML = `<div class="tarjeta-turno"><h2>¡Gracias, ${esc(a.nombre)}!</h2>
          ${r.resenaUrl ? `<p style="margin-top:8px">Nos alegra mucho. ¿Nos ayudás contándolo en Google? A otras personas les sirve para elegirnos.</p>
            <p style="margin-top:16px"><a class="boton" href="${esc(r.resenaUrl)}" target="_blank" rel="noopener">Dejar mi opinión en Google</a></p>`
          : `<p style="margin-top:8px">${n <= 6 ? 'Lamentamos que no haya sido como esperabas. Alguien de la clínica se va a comunicar con vos.' : 'Tu respuesta nos ayuda a mejorar.'}</p>`}
          <p style="margin-top:20px"><a href="index.html" class="boton-texto">Ir a la página</a></p></div>`;
      } catch (e) { const err = $('[data-error]', v); err.textContent = e.message; err.hidden = false; b.disabled = false; b.textContent = 'Enviar'; }
    });
  }

  // ---- Cómo seguís después del tratamiento ----
  async function paginaSeguis() {
    const v = $('[data-vista-seguis]'); const token = tokenDe('t');
    if (!token) { tarjetaError(v, 'Falta el enlace', 'Abrí esta página desde el enlace que te mandamos por WhatsApp.'); return; }
    let a;
    try { a = await apiAviso(encodeURIComponent(token)); } catch (e) { tarjetaError(v, 'No pudimos abrir el enlace', e.message); return; }
    if (a.tipo !== 'postratamiento') { tarjetaError(v, 'Enlace equivocado', 'Este enlace es de otro mensaje.'); return; }
    const telHtml = a.telefonoClinica ? `<a href="tel:${esc(String(a.telefonoClinica).replace(/[^\d+]/g, ''))}">${esc(a.telefonoClinica)}</a>` : '';
    const opciones = (nombre, titulo, l) => `<fieldset class="campo seguis"><legend>${titulo}</legend><div class="seguis-op">${l.map(([val, t]) => `<label><input type="radio" name="${nombre}" value="${val}" required/> <span>${t}</span></label>`).join('')}</div></fieldset>`;
    v.innerHTML = `<div class="tarjeta-turno">
      <p class="saludo-pago">Hola, ${esc(a.nombre)}</p>
      <h2 style="margin-top:8px">¿Cómo seguís después de tu ${esc(String(a.tratamiento).toLowerCase())}?</h2>
      <p class="aviso-urgente">Si te cuesta respirar o tragar, o el sangrado no para, no esperes una respuesta: andá a urgencias${telHtml ? ` y llamá a la clínica al ${telHtml}` : ' y llamá a la clínica'}.</p>
      ${a.respondido ? '<p class="ayuda">Ya nos contaste cómo estabas. Si algo cambió, podés volver a avisar acá.</p>' : ''}
      <form data-seguis>
        <fieldset class="campo seguis"><legend>¿Cuánto te duele ahora?</legend><div class="nps seguis-dolor">${Array.from({ length: 11 }, (_, i) => `<label class="nps-n"><input type="radio" name="dolor" value="${i}" required/><span>${i}</span></label>`).join('')}</div><div class="nps-ref"><span>Nada</span><span>El peor dolor</span></div></fieldset>
        ${opciones('sangrado', '¿Te sangra?', [['no', 'No'], ['poco', 'Un poco'], ['mucho', 'Mucho, no para']])}
        ${opciones('hinchazon', '¿Tenés hinchazón?', [['no', 'No'], ['poca', 'Un poco'], ['mucha', 'Mucha']])}
        ${opciones('fiebre', '¿Tuviste fiebre?', [['no', 'No'], ['si', 'Sí']])}
        ${opciones('dificultad', '¿Te cuesta respirar o tragar?', [['no', 'No'], ['si', 'Sí']])}
        <div class="campo"><label for="seg-com">¿Algo más? <span class="opcional">(opcional)</span></label><textarea id="seg-com" rows="3" maxlength="500"></textarea></div>
        <p class="error" data-error role="alert" hidden></p>
        <div class="acciones-turno"><button class="boton" data-enviar>Enviar</button></div>
      </form></div>`;
    $('[data-seguis]', v).addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = ev.target; const b = $('[data-enviar]', v); b.disabled = true; b.textContent = 'Enviando…';
      const val = (n) => f.querySelector(`[name="${n}"]:checked`).value;
      try {
        const r = await apiAviso(`${encodeURIComponent(token)}/como-seguis`, { method: 'POST', body: { dolor: Number(val('dolor')), sangrado: val('sangrado'), hinchazon: val('hinchazon'), fiebre: val('fiebre') === 'si', dificultad: val('dificultad') === 'si', comentario: $('#seg-com', v).value } });
        const urgente = r.nivel === 'urgente';
        v.innerHTML = `<div class="tarjeta-turno"><h2>${urgente ? 'Comunicate ahora con la clínica' : 'Gracias, ya lo recibimos'}</h2>
          ${urgente ? `<p class="aviso-urgente">Avisamos a ${esc(r.clinica)}, pero no esperes: ${telHtml ? `llamá al ${telHtml}` : 'llamá a la clínica'}. Si te cuesta respirar o tragar, o el sangrado no para, andá a urgencias.</p>`
          : r.nivel === 'atencion' ? `<p style="margin-top:8px">Avisamos a ${esc(r.clinica)} para que vea tu respuesta. Si empeorás, no esperes: ${telHtml ? `llamá al ${telHtml}` : 'llamá a la clínica'}.</p>`
            : `<p style="margin-top:8px">Seguí con los cuidados que te indicaron. Si algo cambia, volvé a este enlace${telHtml ? ` o llamá al ${telHtml}` : ''}.</p>`}</div>`;
        window.scrollTo(0, 0);
      } catch (e) { const err = $('[data-error]', v); err.textContent = e.message; err.hidden = false; b.disabled = false; b.textContent = 'Enviar'; }
    });
  }

  // ---- Mi pago: enlace privado que llega en el aviso de cobro (sin cuenta) ----
  async function apiPago(ruta, { method = 'GET', body, form } = {}) {
    let r;
    try { r = await fetch(`${API}/pago/${ruta}`, { method, headers: body ? { ...CAB, 'Content-Type': 'application/json' } : CAB, body: form || (body ? JSON.stringify(body) : undefined) }); }
    catch (_e) { throw new Error('No hay conexión. Revisá tu internet y probá de nuevo.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || 'No se pudo completar. Probá de nuevo en unos minutos.');
    return j;
  }
  /* Presupuesto interactivo: el paciente ve las piezas, marca lo que quiere hacerse (o la opción que prefiere), ve el total y
     las cuotas estimadas al momento, y confirma con su nombre. El servidor vuelve a calcular todo. */
  const DIENTES = [['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28'], ['48', '47', '46', '45', '44', '43', '42', '41', '31', '32', '33', '34', '35', '36', '37', '38']];
  const DE_LECHE = [['55', '54', '53', '52', '51', '61', '62', '63', '64', '65'], ['85', '84', '83', '82', '81', '71', '72', '73', '74', '75']];
  function nombrePieza(n) {
    const c = Number(String(n)[0]); const d = Number(String(n)[1]);
    const nom = c > 4 ? ['', 'incisivo central', 'incisivo lateral', 'canino', 'primera muela', 'segunda muela'][d] : ['', 'incisivo central', 'incisivo lateral', 'canino', 'primer premolar', 'segundo premolar', 'primera muela', 'segunda muela', 'muela de juicio'][d];
    if (!nom) return '';
    return `${nom}${c > 4 ? ' de leche' : ''}, ${[1, 2, 5, 6].includes(c) ? 'arriba' : 'abajo'} a la ${[1, 4, 5, 8].includes(c) ? 'derecha' : 'izquierda'}`;
  }
  function bocaHtml(p) {
    const piezas = new Set(p.items.map((i) => String(i.pieza || '')).filter((x) => /^[1-8][1-8]$/.test(x)));
    if (!piezas.size) return '';
    const filas = [...piezas].some((x) => Number(x[0]) > 4) ? [DIENTES[0], DE_LECHE[0], DE_LECHE[1], DIENTES[1]] : DIENTES;
    const diente = (n) => { const d = Number(n[1]); const ancho = d >= 6 ? 'muela' : d >= 4 && Number(n[0]) < 5 ? 'premolar' : d >= 4 ? 'muela' : 'frente'; return `<span class="pz pz-${ancho}${piezas.has(n) ? ' marcada' : ''}" ${piezas.has(n) ? `data-pz="${n}"` : ''}>${piezas.has(n) ? n : ''}</span>`; };
    return `<figure class="boca" role="img" aria-label="Piezas a tratar: ${esc([...piezas].map((n) => `${n}, ${nombrePieza(n)}`).join('; '))}">${filas.map((f) => `<div class="boca-fila">${f.map(diente).join('')}</div>`).join('')}<figcaption><span>Tu lado derecho</span><span>Tu lado izquierdo</span></figcaption></figure>`;
  }
  function propuestaHtml(p, e) {
    const vistos = new Set(); const id = (x) => `${x}-${p.id}`;
    const fila = (i, tipo, marcado) => `<li class="prop-item"><label><input type="${tipo}" ${tipo === 'radio' ? `name="alt-${p.id}-${i.alternativa}"` : ''} value="${i.id}" data-item ${marcado ? 'checked' : ''} ${e.puedeAceptar ? '' : 'disabled'} />
      <span><strong>${esc(i.descripcion || 'Tratamiento')}</strong>${i.cantidad > 1 ? ` × ${i.cantidad}` : ''}${i.pieza ? `<br><span class="ayuda">Pieza ${esc(i.pieza)}${nombrePieza(i.pieza) ? `: ${nombrePieza(i.pieza)}` : ''}</span>` : ''}</span></label><span class="monto">${gs(i.subtotal)}</span></li>`;
    const lista = p.items.map((i) => {
      if (!i.alternativa) return fila(i, 'checkbox', true);
      if (vistos.has(i.alternativa)) return '';
      vistos.add(i.alternativa);
      const ops = p.items.filter((x) => x.alternativa === i.alternativa);
      if (ops.length < 2) return fila(i, 'checkbox', true);
      return `<li class="prop-grupo"><fieldset><legend>Elegí una opción</legend><ul>${ops.map((x, k) => fila(x, 'radio', k === 0)).join('')}
        <li class="prop-item"><label><input type="radio" name="alt-${p.id}-${i.alternativa}" value="" data-ninguna ${e.puedeAceptar ? '' : 'disabled'} /> <span>Ninguna de estas</span></label></li></ul></fieldset></li>`;
    }).join('');
    return `<section class="presu-pago" data-presu="${p.id}"><h2>Tu presupuesto</h2>
      <p class="ayuda">Del ${esc(fechaCorta(p.fecha))}${p.odontologo ? ` · ${esc(p.odontologo)}` : ''}${p.vencimiento ? ` · válido hasta el ${esc(fechaCorta(p.vencimiento))}` : ''}</p>
      ${bocaHtml(p)}
      ${p.imagenes ? `<div class="prop-imgs" data-imgs="${p.imagenes}"></div>` : ''}
      <ul class="prop-lista">${lista}</ul>
      ${p.descuento ? `<p class="total-pago ayuda">Descuento del ${p.descuento}%: <span data-desc></span></p>` : ''}
      <p class="total-pago">Total elegido: <strong data-total aria-live="polite"></strong></p>
      ${e.financiacion ? `<div class="campo"><label for="${id('cuotas')}">¿Cómo preferís pagar?</label><select id="${id('cuotas')}" data-cuotas><option value="">Un solo pago</option>${e.financiacion.cuotas.map((n) => `<option value="${n}">${n} cuotas</option>`).join('')}</select><p class="ayuda" data-simulacion></p></div>` : ''}
      <div class="campo"><label for="${id('nota')}">¿Querés decirnos algo? <span class="opcional">(opcional)</span></label><input id="${id('nota')}" maxlength="500" data-nota /></div>
      ${e.puedeAceptar ? `<div data-confirmar hidden><div class="campo"><label for="${id('nombre')}">Tu nombre y apellido</label><input id="${id('nombre')}" maxlength="120" autocomplete="name" data-nombre /></div>
        <label class="prop-acuerdo" data-fila-acuerdo><input type="checkbox" data-acuerdo /> <span>Estoy de acuerdo con los tratamientos y los precios elegidos.</span></label></div>` : ''}
      <p class="error-pago" role="alert" data-error hidden></p>
      <div class="acciones-turno">${e.puedeAceptar ? '<button type="button" class="boton" data-aceptar>Aceptar lo elegido</button><button type="button" class="boton boton-claro" data-consulta>Tengo una consulta</button><button type="button" class="boton-texto" data-rechazar>No me interesa</button>' : '<button type="button" class="boton" data-consulta data-empezar>Quiero empezar</button><button type="button" class="boton boton-claro" data-consulta>Tengo una consulta</button>'}</div></section>`;
  }
  function activarPropuesta(s, p, e, token, recargar) {
    const ruta = `${encodeURIComponent(token)}/presupuesto/${p.id}`; const err = $('[data-error]', s); const ci = $('[data-imgs]', s);
    if (ci) for (let n = 0; n < p.imagenes; n++) { const im = new Image(); im.alt = `Imagen ${n + 1} de tu caso`; im.loading = 'lazy'; im.onerror = () => im.remove(); im.src = deClinica(`/api/web/publico/pago/${ruta}/imagen/${n}`); ci.append(im); }
    const elegidos = () => $$('[data-item]', s).filter((x) => x.checked).map((x) => Number(x.value));
    const pintar = () => {
      const sel = new Set(elegidos()); const bruto = p.items.filter((i) => sel.has(i.id)).reduce((a, i) => a + i.subtotal, 0); const total = Math.round(bruto * (1 - p.descuento / 100));
      $('[data-total]', s).textContent = gs(total); if ($('[data-desc]', s)) $('[data-desc]', s).textContent = `−${gs(bruto - total)}`;
      const piezas = new Set(p.items.filter((i) => sel.has(i.id)).map((i) => String(i.pieza))); $$('[data-pz]', s).forEach((d) => d.classList.toggle('elegida', piezas.has(d.dataset.pz)));
      const q = $('[data-cuotas]', s); if (q) { const n = Number(q.value); const ent = Math.round(total * e.financiacion.entrega / 100); $('[data-simulacion]', s).textContent = n && total ? `${ent ? `Entrega de ${gs(ent)} y ` : ''}${n} cuotas de ${gs(Math.ceil((total - ent) / n))}, aproximadamente. La clínica te confirma el plan.` : ''; }
      const b = $('[data-aceptar]', s); if (b) b.disabled = !sel.size;
    };
    s.addEventListener('change', pintar); pintar();
    const mandar = async (cuerpo, ok) => {
      err.hidden = true; $$('button', s).forEach((b) => { b.disabled = true; });
      try {
        await apiPago(ruta, { method: 'POST', body: { nota: $('[data-nota]', s).value, version: p.version, ...cuerpo } });
        s.innerHTML = `<h2>Tu presupuesto</h2><p class="ok-pago" role="status">${esc(ok)}</p>`;
        if (cuerpo.respuesta === 'aceptar' && !e.presupuestos.some((x) => x.id !== p.id)) s.scrollIntoView({ block: 'center' });
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false; $$('button', s).forEach((b) => { b.disabled = false; }); pintar();
        if (/actualiz/i.test(ex.message)) { const b = document.createElement('button'); b.type = 'button'; b.className = 'boton-texto'; b.textContent = 'Actualizar'; b.addEventListener('click', recargar); err.append(' ', b); }
      }
    };
    // El primer toque muestra los datos para confirmar; el segundo confirma.
    const conf = $('[data-confirmar]', s); let modo = null;
    const pedir = (m, texto) => { modo = m; conf.hidden = false; $('[data-fila-acuerdo]', s).hidden = m !== 'aceptar'; $(m === 'aceptar' ? '[data-aceptar]' : '[data-rechazar]', s).textContent = texto; $('[data-nombre]', s).focus(); };
    const on = (sel, fn) => { const b = $(sel, s); if (b) b.addEventListener('click', fn); };
    on('[data-aceptar]', () => {
      if (modo !== 'aceptar') { pedir('aceptar', 'Confirmar'); return; }
      const q = $('[data-cuotas]', s);
      mandar({ respuesta: 'aceptar', items: elegidos(), nombre: $('[data-nombre]', s).value, acepta: $('[data-acuerdo]', s).checked, cuotas: q && q.value ? Number(q.value) : undefined }, '¡Listo! Recibimos tu confirmación. Te contactamos para darte el turno.');
    });
    on('[data-rechazar]', () => { if (modo !== 'rechazar') { pedir('rechazar', 'Confirmar que no me interesa'); return; } mandar({ respuesta: 'rechazar', nombre: $('[data-nombre]', s).value }, 'Gracias por avisarnos. Si cambiás de idea, escribinos.'); });
    $$('[data-consulta]', s).forEach((b) => b.addEventListener('click', () => { const emp = b.hasAttribute('data-empezar'); mandar({ respuesta: emp ? 'quiero_empezar' : 'consulta' }, emp ? '¡Genial! Te vamos a contactar para darte el turno.' : 'Recibimos tu consulta. Te respondemos a la brevedad.'); }));
  }

  async function paginaPago() {
    const v = $('[data-vista-pago]');
    const m = location.hash.match(/^#t=([\w-]{20,100})$/);
    if (!m) { v.innerHTML = '<div class="tarjeta-turno"><h2>Falta el enlace</h2><p style="margin-top:8px">Abrí esta página desde el enlace que te mandamos por WhatsApp.</p><p style="margin-top:20px"><a class="boton" href="index.html">Ir a la página</a></p></div>'; return; }
    const token = m[1];
    const cargar = async () => {
      let e;
      try { e = await apiPago(encodeURIComponent(token)); } catch (ex) {
        v.innerHTML = `<div class="tarjeta-turno"><h2>No pudimos abrir el enlace</h2><p style="margin-top:8px">${esc(ex.message)}</p><p style="margin-top:20px"><a class="boton" href="index.html">Ir a la página</a></p></div>`;
        return;
      }
      const wa = e.whatsappClinica ? `https://wa.me/${e.whatsappClinica}?text=${encodeURIComponent(`Hola, soy ${e.nombre}. Te escribo por mi pago.`)}` : null;
      const deudas = e.cuotas.map((q) => ({ tipo: 'cuota', id: q.id, titulo: `Cuota ${q.numero} de ${q.de}`, detalle: `${q.vencida ? 'Venció' : 'Vence'} el ${fechaCorta(q.vencimiento)}`, monto: q.monto, vencida: q.vencida, enRevision: q.enRevision }));
      deudas.push(...e.porPagar.map(deudaPresupuesto)); if (e.atenciones) deudas.push(deudaACuenta(e.atenciones));
      const total = deudas.filter((d) => !d.enRevision).reduce((s, d) => s + d.monto, 0);
      v.innerHTML = `<div class="tarjeta-turno tarjeta-pago">
        <p class="saludo-pago">Hola, ${esc(e.nombre)}</p>
        ${deudas.length ? `<h2>Lo que tenés pendiente</h2>
          <ul class="lista-cuenta">${deudas.map((d, i) => `<li class="turno-item ${d.vencida ? 'vencida' : ''}"><div><strong>${esc(d.titulo)}</strong><br><span class="ayuda">${esc(d.detalle)}</span></div>
            <div class="turno-acc"><strong class="monto">${gs(d.monto)}</strong>${d.enRevision ? '<span class="estado">En revisión</span>' : `${e.pagoOnline && !d.sinOnline ? `<button type="button" class="boton boton-chico" data-pagar-ahora="${d.id}">Pagar ahora</button>` : ''}${e.puedeInformar ? `<button type="button" class="${e.pagoOnline && !d.sinOnline ? 'boton-texto' : 'boton boton-chico'}" data-pagar="${i}">${e.pagoOnline && !d.sinOnline ? 'Ya transferí' : 'Pagar'}</button>` : ''}`}</div></li>`).join('')}</ul>
          ${total ? `<p class="total-pago">Total pendiente: <strong>${gs(total)}</strong></p>` : ''}${aFavorHtml(e.aFavor, true)}` : (e.presupuestos.length ? '' : '<h2>¡Estás al día!</h2><p>No tenés pagos pendientes. Gracias.</p>')}
        <div data-form-pago></div>
        ${e.presupuestos.map((p) => propuestaHtml(p, e)).join('')}
        ${!e.puedeInformar && deudas.length ? '<p class="ayuda" style="margin-top:12px">Podés pagar en la clínica. Si ya pagaste, avisanos.</p>' : ''}
        <div class="acciones-turno" style="margin-top:20px">${wa ? `<a class="boton boton-claro" href="${esc(wa)}" target="_blank" rel="noopener">Escribir a la clínica</a>` : ''}<a href="index.html" class="boton-texto">Ir a la página</a></div>
        <p class="ayuda" style="margin-top:16px">Este enlace es personal: no lo compartas.</p>
      </div>`;
      $$('[data-pagar-ahora]', v).forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true; const texto = b.textContent; b.textContent = 'Abriendo el pago…';
        try {
          const r = await apiPago(`${encodeURIComponent(token)}/online`, { method: 'POST', body: { cuotaId: Number(b.dataset.pagarAhora) } });
          if (!r || !/^https:\/\//.test(r.url || '')) throw new Error('No se pudo abrir el pago. Probá de nuevo.');
          location.href = r.url;
        } catch (ex) { aviso(ex.message); b.disabled = false; b.textContent = texto; }
      }));
      $$('[data-pagar]', v).forEach((b) => b.addEventListener('click', () => formPago($('[data-form-pago]', v), e, deudas[Number(b.dataset.pagar)], cargar,
        (fd) => apiPago(`${encodeURIComponent(token)}/comprobante`, { method: 'POST', form: fd }))));
      e.presupuestos.forEach((p) => activarPropuesta($(`[data-presu="${p.id}"]`, v), p, e, token, cargar));
    };
    await cargar();
  }

  async function panelComprobantes(p) {
    const e = await cuentaApi('/estado');
    if (e.sinVerificar) return panelSinVerificar(p, 'Comprobantes');
    p.innerHTML = `<h2>Pagos realizados</h2>
      ${e.pagos.length ? `<ul class="lista-cuenta lista-simple">${e.pagos.map((x) => `<li><span>${esc(fechaCorta(x.fecha))}</span><span><strong>${gs(x.monto)}</strong> ${x.concepto ? `· ${esc(x.concepto)}` : ''}</span>
          <span class="docs"><button type="button" class="boton-texto" data-recibo="${x.id}">Recibo</button>${x.factura_id ? `<button type="button" class="boton-texto" data-factura="${x.factura_id}" data-num="${esc(x.factura_numero)}">Comprobante ${esc(x.factura_numero)}</button>` : ''}</span></li>`).join('')}</ul>`
        : '<p class="vacio">Todavía no hay pagos registrados.</p>'}
      <p class="ayuda" style="margin-top:16px">Los comprobantes son internos de la clínica (no son factura fiscal).</p>`;
    $$('[data-recibo]', p).forEach((b) => b.addEventListener('click', () => bajarPdf(`/recibos/${b.dataset.recibo}`, `recibo-${b.dataset.recibo}.pdf`)));
    $$('[data-factura]', p).forEach((b) => b.addEventListener('click', () => bajarPdf(`/facturas/${b.dataset.factura}`, `comprobante-${b.dataset.num}.pdf`)));
  }

  const EST_PLAN = { pendiente: 'Por empezar', aprobado: 'Aprobado', en_proceso: 'En curso', finalizado: 'Terminado' };
  const EST_ETAPA = { pendiente: '○', en_progreso: '◐', completado: '●' };
  const TIPO_EST = { radiografia: 'Radiografía', panoramica: 'Panorámica', periapical: 'Periapical', bitewing: 'Bitewing', tomografia: 'Tomografía', cefalometria: 'Cefalometría', laboratorio: 'Laboratorio', otro: 'Estudio' };
  const EST_PRES = { enviado: 'Para decidir', aceptado: 'Aceptado', rechazado: 'No aceptado', vencido: 'Vencido' };
  async function panelSalud(p) {
    let d;
    try { d = await cuentaApi('/clinico'); } catch (e) { if (/identidad/.test(e.message)) { p.innerHTML = `<h2>Mi tratamiento</h2><p class="vacio">${esc(e.message)}</p>`; return; } throw e; }
    const activos = d.tratamientos.filter((t) => t.estado !== 'finalizado'); const terminados = d.tratamientos.filter((t) => t.estado === 'finalizado');
    const trat = (t) => `<li class="turno-item"><div><strong>${esc(t.nombre)}</strong>${t.pieza ? ` <span class="ayuda">· pieza ${esc(t.pieza)}</span>` : ''}<br>
        <span class="ayuda">${esc(EST_PLAN[t.estado] || t.estado)}${t.odontologo ? ` · ${esc(t.odontologo)}` : ''}${t.sesiones_totales > 1 ? ` · sesión ${t.sesiones_realizadas} de ${t.sesiones_totales}` : ''}</span>
        ${t.sesiones_totales > 1 && t.estado !== 'finalizado' ? `<span class="progreso" aria-hidden="true"><span style="width:${Math.round((Number(t.sesiones_realizadas) / Number(t.sesiones_totales)) * 100)}%"></span></span>` : ''}
        ${t.etapas.length ? `<ol class="etapas-portal">${t.etapas.map((e) => `<li class="${e.estado}"><span aria-hidden="true">${EST_ETAPA[e.estado] || '○'}</span> ${esc(e.nombre)}</li>`).join('')}</ol>` : ''}</div></li>`;
    p.innerHTML = `<h2>Próximos controles</h2>
      ${d.controles.length ? `<ul class="lista-cuenta lista-simple">${d.controles.map((c) => `<li><span>${esc(c.nombre)}</span><span>${c.vencido ? `<strong class="alerta">Te correspondía el ${esc(fechaCorta(c.fecha))}</strong>` : esc(fechaCorta(c.fecha))}</span><span><a class="boton-texto" href="reservar.html">Reservar</a></span></li>`).join('')}</ul>` : '<p class="vacio">No tenés controles programados por ahora.</p>'}
      <h2 class="panel-sub">Tratamientos en curso</h2>
      ${activos.length ? `<ul class="lista-cuenta">${activos.map(trat).join('')}</ul>` : '<p class="vacio">No tenés tratamientos en curso.</p>'}
      ${terminados.length ? `<details style="margin-top:12px"><summary>Tratamientos terminados (${terminados.length})</summary><ul class="lista-cuenta">${terminados.map(trat).join('')}</ul></details>` : ''}
      <h2 class="panel-sub">Presupuestos</h2>
      ${d.presupuestos.length ? `<ul class="lista-cuenta lista-simple">${d.presupuestos.map((x) => `<li><span>${esc(fechaCorta(x.fecha))}</span><span><strong>${gs(x.total)}</strong> · ${esc(EST_PRES[x.estado] || x.estado)}</span><span class="docs"><button type="button" class="boton-texto" data-pres="${x.id}">Descargar</button></span></li>`).join('')}</ul>` : '<p class="vacio">No tenés presupuestos.</p>'}
      <h2 class="panel-sub">Recetas</h2>
      ${d.recetas.length ? `<ul class="lista-cuenta lista-simple">${d.recetas.map((r) => `<li><span>${esc(fechaCorta(r.fecha))}</span><span>${esc(r.items.map((i) => [i.medicamento, i.dosis, i.frecuencia].filter(Boolean).join(' ')).join(' · ') || 'Indicaciones')}${r.odontologo ? ` <span class="ayuda">· ${esc(r.odontologo)}</span>` : ''}</span><span class="docs"><button type="button" class="boton-texto" data-receta="${r.id}">Descargar</button></span></li>`).join('')}</ul>` : '<p class="vacio">No tenés recetas.</p>'}
      <h2 class="panel-sub">Estudios</h2>
      ${d.estudios.length ? `<ul class="lista-cuenta lista-simple">${d.estudios.map((e) => `<li><span>${e.fecha ? esc(fechaCorta(e.fecha)) : ''}</span><span>${esc(TIPO_EST[e.tipo] || 'Estudio')}${e.pieza ? ` · pieza ${esc(e.pieza)}` : ''}${e.descripcion ? ` <span class="ayuda">· ${esc(e.descripcion)}</span>` : ''}</span><span class="docs"><button type="button" class="boton-texto" data-estudio="${e.id}" data-ext="${e.mime === 'application/pdf' ? 'pdf' : e.mime === 'image/png' ? 'png' : 'jpg'}">Descargar</button></span></li>`).join('')}</ul>` : '<p class="vacio">Tu odontólogo todavía no compartió estudios con vos.</p>'}`;
    $$('[data-pres]', p).forEach((b) => b.addEventListener('click', () => bajarPdf(`/presupuestos/${b.dataset.pres}`, `presupuesto-${b.dataset.pres}.pdf`)));
    $$('[data-receta]', p).forEach((b) => b.addEventListener('click', () => bajarPdf(`/recetas/${b.dataset.receta}`, `receta-${b.dataset.receta}.pdf`)));
    $$('[data-estudio]', p).forEach((b) => b.addEventListener('click', () => bajarPdf(`/estudios/${b.dataset.estudio}`, `estudio-${b.dataset.estudio}.${b.dataset.ext}`)));
  }

  async function panelDatos(p) {
    const [y, ant, pri] = await Promise.all([cuentaApi('/yo'), cuentaApi('/antecedentes'), cuentaApi('/privacidad')]);
    const fila = (t, v) => `<div><dt>${t}</dt><dd>${esc(v || '—')}</dd></div>`;
    p.innerHTML = `<h2>Mis datos</h2>
      <dl class="mis-datos">${fila('Nombre', `${y.nombre} ${y.apellido}`)}${fila('Cédula', y.ci)}${fila('Nacimiento', y.fecha_nacimiento ? fechaCorta(y.fecha_nacimiento) : '')}</dl>
      <p class="ayuda">Para corregir nombre, cédula o fecha de nacimiento, <a href="contacto.html">avisanos</a>.</p>
      <form class="formulario" data-f-datos novalidate style="margin-top:20px"><h2>Contacto</h2>
        <div class="campo-fila"><div class="campo"><label for="d-tel">Celular / WhatsApp</label><input id="d-tel" name="telefono" inputmode="tel" maxlength="40" required value="${esc(y.telefono || '')}" /></div>
        <div class="campo"><label for="d-mail">Email <span class="opcional">(opcional)</span></label><input id="d-mail" name="email" type="email" maxlength="150" value="${esc(y.email || '')}" /></div></div>
        <div class="campo-fila"><div class="campo"><label for="d-dir">Dirección <span class="opcional">(opcional)</span></label><input id="d-dir" name="direccion" maxlength="300" value="${esc(y.direccion || '')}" /></div>
        <div class="campo"><label for="d-ciu">Ciudad <span class="opcional">(opcional)</span></label><input id="d-ciu" name="ciudad" maxlength="100" value="${esc(y.ciudad || '')}" /></div></div>
        <p class="error" data-error role="alert" hidden></p>
        <div><button class="boton" type="submit">Guardar contacto</button></div></form>
      <form class="formulario" data-f-ant novalidate style="margin-top:28px"><h2>Mi salud (antecedentes)</h2>
        <p class="ayuda">Esto lo ve tu odontólogo antes de atenderte. Si tomás medicación o tenés alergias, es importante que esté al día.</p>
        <div class="campo"><label for="h-al">Alergias <span class="opcional">(por ej.: penicilina, látex)</span></label><input id="h-al" name="alergias" maxlength="1000" value="${esc(ant.alergias || '')}" placeholder="Ninguna" /></div>
        <div class="campo"><label for="h-me">Medicación que tomás</label><input id="h-me" name="medicamentos" maxlength="1000" value="${esc(ant.medicamentos || '')}" placeholder="Ninguna" /></div>
        <div class="campo"><label for="h-an">Enfermedades o tratamientos médicos <span class="opcional">(diabetes, presión, embarazo, cirugías…)</span></label><textarea id="h-an" name="antecedentesMedicos" rows="3" maxlength="3000">${esc(ant.antecedentes_medicos || '')}</textarea></div>
        <div class="campo-fila"><div class="campo"><label for="h-gs">Grupo sanguíneo <span class="opcional">(si lo sabés)</span></label><select id="h-gs" name="grupoSanguineo"><option value="">No sé</option>${['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((g) => `<option ${ant.grupo_sanguineo === g ? 'selected' : ''}>${g}</option>`).join('')}</select></div>
        <div class="campo"><label for="h-ce">Contacto de emergencia <span class="opcional">(nombre y teléfono)</span></label><input id="h-ce" name="contactoEmergencia" maxlength="200" value="${esc(ant.contacto_emergencia || '')}" /></div></div>
        <p class="error" data-error role="alert" hidden></p>
        <div><button class="boton" type="submit">Guardar antecedentes</button></div></form>
      <form class="formulario" data-f-clave novalidate style="margin-top:28px"><h2>Cambiar contraseña</h2>
        <div class="campo"><label for="c-act">Contraseña actual</label><input id="c-act" name="actual" type="password" autocomplete="current-password" required /></div>
        <div class="campo-fila"><div class="campo"><label for="c-n1">Nueva contraseña</label><input id="c-n1" name="nueva" type="password" autocomplete="new-password" required /></div>
        <div class="campo"><label for="c-n2">Repetila</label><input id="c-n2" name="nueva2" type="password" autocomplete="new-password" required /></div></div>
        <p class="error" data-error role="alert" hidden></p>
        <div><button class="boton" type="submit">Cambiar contraseña</button></div></form>
      <form class="formulario" data-f-pri style="margin-top:28px"><h2>Mensajes y privacidad</h2>
        <label class="casilla"><input type="checkbox" name="recordatorios" ${pri.recordatorios ? 'checked' : ''}/> <span>Quiero que me recuerden mis turnos</span></label>
        <label class="casilla"><input type="checkbox" name="mensajes" ${pri.mensajes ? 'checked' : ''}/> <span>Pueden escribirme por WhatsApp (cuidados, controles, pagos)</span></label>
        <div><button class="boton" type="submit">Guardar</button></div></form>
      <form class="formulario" data-f-ped style="margin-top:28px"><h2>Pedidos sobre mis datos</h2>
        <p class="ayuda">Podés pedir una copia, una corrección o que se eliminen. Te respondemos dentro de los ${pri.plazo} días. <a href="privacidad.html">Cómo cuidamos tus datos</a>.</p>
        <div class="campo"><label for="p-tipo">Qué necesitás</label><select id="p-tipo" name="tipo">${Object.entries(pri.tipos).filter(([k]) => k !== 'mensajes').map(([k, t]) => `<option value="${k}">${esc(t.replace(/\bsus\b/, 'mis'))}</option>`).join('')}</select></div>
        <div class="campo"><label for="p-det">Detalle <span class="opcional">(qué hay que corregir, o lo que quieras aclarar)</span></label><textarea id="p-det" name="detalle" rows="2" maxlength="1000"></textarea></div>
        <p class="error" data-error role="alert" hidden></p>
        <div><button class="boton" type="submit">Enviar pedido</button></div>
        ${pri.pedidos.length ? `<ul class="lista-cuenta lista-simple">${pri.pedidos.map((x) => `<li><span>${esc(fechaCorta(x.creadoEn.slice(0, 10)))}</span><span><strong>${esc(pri.tipos[x.tipo].replace(/\bsus\b/, 'mis'))}</strong> · ${x.estado === 'pendiente' ? `en curso, antes del ${esc(fechaCorta(x.vence))}` : x.estado === 'resuelta' ? 'resuelto' : 'no correspondía'}${x.respuesta ? `<br><span class="ayuda">${esc(x.respuesta)}</span>` : ''}</span></li>`).join('')}</ul>` : ''}</form>`;
    const fpr = $('[data-f-pri]', p);
    fpr.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await cuentaApi('/privacidad', { method: 'PUT', body: { mensajes: fpr.mensajes.checked, recordatorios: fpr.recordatorios.checked } }); aviso('Preferencias guardadas'); } catch (e) { aviso(e.message); } });
    const fpe = $('[data-f-ped]', p);
    fpe.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const err = $('[data-error]', fpe); err.hidden = true; const b = $('button[type=submit]', fpe); b.disabled = true;
      try { await cuentaApi('/privacidad/pedidos', { method: 'POST', body: { tipo: fpe.tipo.value, detalle: fpe.detalle.value } }); aviso('Pedido enviado'); await panelDatos(p); } catch (e) { err.textContent = e.message; err.hidden = false; b.disabled = false; }
    });
    const fd = $('[data-f-datos]', p);
    fd.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const err = $('[data-error]', fd); err.hidden = true;
      if (fd.telefono.value.replace(/\D/g, '').length < 6) { err.textContent = 'Escribí tu celular'; err.hidden = false; return; }
      const b = $('button[type=submit]', fd); b.disabled = true;
      try { await cuentaApi('/yo', { method: 'PUT', body: { telefono: fd.telefono.value, email: fd.email.value, direccion: fd.direccion.value, ciudad: fd.ciudad.value } }); aviso('Datos guardados'); }
      catch (e) { err.textContent = e.message; err.hidden = false; }
      b.disabled = false;
    });
    const fa = $('[data-f-ant]', p);
    fa.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const err = $('[data-error]', fa); err.hidden = true;
      const b = $('button[type=submit]', fa); b.disabled = true;
      try { await cuentaApi('/antecedentes', { method: 'PUT', body: { alergias: fa.alergias.value, medicamentos: fa.medicamentos.value, antecedentesMedicos: fa.antecedentesMedicos.value, grupoSanguineo: fa.grupoSanguineo.value, contactoEmergencia: fa.contactoEmergencia.value } }); aviso('Antecedentes guardados. Gracias por mantenerlos al día.'); }
      catch (e) { err.textContent = e.message; err.hidden = false; }
      b.disabled = false;
    });
    const f = $('[data-f-clave]', p);
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const err = $('[data-error]', f); err.hidden = true;
      if (f.nueva.value !== f.nueva2.value) { err.textContent = 'Las dos contraseñas no coinciden'; err.hidden = false; return; }
      try { const r = await cuentaApi('/clave', { method: 'POST', body: { actual: f.actual.value, nueva: f.nueva.value } }); guardarSesion({ token: r.token, ...r.paciente }); f.reset(); aviso('Contraseña cambiada'); }
      catch (e) { err.textContent = e.message; err.hidden = false; }
    });
  }

  iniciar();
})();
