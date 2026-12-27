/* Escritorio de DOVA, con la forma de trabajo de Windows y los colores de DOVA.
   Este archivo arma lo que es propio del escritorio:
   - la barra de tareas de abajo: botón Menú (el logo de DOVA), buscador, funciones
     ancladas, ventanas abiertas y la bandeja (avisos, caja, reloj y Salir);
   - el menú Inicio: todas las funciones agrupadas, un filtro para encontrarlas,
     las ventanas recientes y el usuario;
   - los accesos directos del escritorio (Nuevo turno, Pacientes, Nueva factura…), con nombre;
   - el panel del reloj (usuario, clínica, caja, próximo turno).
   En el celular la barra queda arriba y los accesos de todos los días abajo.
   El contenido de cada pantalla es el mismo de siempre (app/pages). */
(function () {
  'use strict';
  // Accesos directos: [id, título, ícono, permiso, acción]. Los de acción abren directo
  // el formulario (sin pasar por la sección); el resto abre la sección.
  const ACCESOS = [
    ['nuevo-turno', 'Nuevo turno', 'calendario', 'agenda.create', () => DovaRapido.turno()],
    ['pacientes', 'Pacientes: ver ficha o dar de alta', 'pacientes', 'pacientes.view', () => DovaRapido.paciente(navegar)],
    ['nueva-factura', 'Nueva factura', 'efectivo', 'facturacion.crear', () => navegar('facturacion', 'nueva')],
    ['nuevo-presupuesto', 'Nuevo presupuesto', 'tarjeta', 'presupuestos.manage', () => navegar('presupuestos', 'nuevo')],
    ['informes', 'Informes', 'documento'], ['usuarios', 'Usuarios', 'persona'],
    ['auditoria', 'Historial de cambios', 'historial'], ['configuracion', 'Configuración', 'herramienta'],
  ];
  // Ícono de cada sección (menú Inicio, barra de tareas y barra de título de las ventanas).
  const ICONO_RUTA = {
    dashboard: 'inicio', agenda: 'calendario', presupuestos: 'tarjeta', caja: 'caja', facturacion: 'comprobante', seguimiento: 'telefono', whatsapp: 'mensaje', interesados: 'persona', privacidad: 'candado', aprender: 'documento', automatizaciones: 'lista', sucursales: 'carpeta', integraciones: 'llave',
    ortodoncia: 'diente', web: 'celular', operaciones: 'llave', pacientes: 'pacientes', paciente: 'pacientes', consulta: 'evolucion',
    inventario: 'lista', catalogo: 'curacion', indicadores: 'grafico', finanzas: 'efectivo', informes: 'documento',
    configuracion: 'herramienta', usuarios: 'persona', auditoria: 'historial', helpdesk: 'ticket', plataforma: 'escudo',
  };
  const iconoRuta = (ruta, tam) => (window.DovaIcono ? DovaIcono(ICONO_RUTA[ruta] || 'carpeta', tam || 16) : '');
  window.DovaIconoRuta = iconoRuta;
  // Anclados en la barra de tareas (si el usuario tiene la sección).
  const ANCLADOS = ['agenda', 'pacientes', 'caja', 'presupuestos', 'informes'];
  // Ventana abierta → ícono que queda marcado.
  const ICONO_DE_RUTA = { facturacion: 'nueva-factura', presupuestos: 'nuevo-presupuesto', paciente: 'pacientes' };
  const NOMBRES = { paciente: 'Ficha del paciente', consulta: 'Consulta' };
  const CLAVE = 'dova-mec-recientes';
  const MAX = 8;
  let navegar = null;
  let reloj = null;
  // Adentro de una ventana no va nada de esto (la ventana ya tiene su barra de título).
  const enVentana = () => document.documentElement.classList.contains('dova-modo-ventana') || new URLSearchParams(location.search).get('ventana') === '1';
  const escritorio = () => !enVentana() && !!window.DovaVentanas;

  const { esc } = DovaAyudantes;
  const leer = () => { try { const v = JSON.parse(sessionStorage.getItem(CLAVE) || '[]'); return Array.isArray(v) ? v : []; } catch (_e) { return []; } };
  const guardar = (l) => { try { sessionStorage.setItem(CLAVE, JSON.stringify(l)); } catch (_e) { /* sin almacenamiento */ } };
  const ahoraPy = () => new Date().toLocaleString('es-PY', { timeZone: 'America/Asuncion', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const { fmtGs } = DovaAyudantes;
  const etiquetaMenu = (ruta) => {
    const b = document.querySelector(`#menu-root [data-ruta="${ruta}"]:not([data-sub])`);
    return b ? b.textContent.replace(/[^\p{L}\p{N} .,()/-]+/gu, '').trim() : (NOMBRES[ruta] || null);
  };

  function dibujarIconos() {
    const cont = document.getElementById('mec-iconos');
    if (!cont) return;
    const puede = (p) => DOVA.tienePermiso && DOVA.tienePermiso(p);
    const visibles = ACCESOS.filter(([r, , , permiso, accion]) => (accion ? puede(permiso) && (r !== 'pacientes' || document.querySelector('#menu-root [data-ruta="pacientes"]'))
      : (r === 'configuracion' || document.querySelector(`#menu-root [data-ruta="${r}"]`))));
    const corto = { pacientes: 'Pacientes', auditoria: 'Historial' };
    cont.innerHTML = visibles.map(([r, t, i]) => `<button type="button" class="mec-icono" data-mec-ir="${r}" title="${esc(t)}" aria-label="${esc(t)}"><span class="mec-icono-dibujo">${window.DovaIcono ? DovaIcono(i, 22) : ''}</span><span class="mec-icono-nombre">${esc(corto[r] || t)}</span></button>`).join('');
    cont.querySelectorAll('[data-mec-ir]').forEach((b) => b.addEventListener('click', () => {
      const a = ACCESOS.find(([r]) => r === b.dataset.mecIr);
      if (!a || !navegar) return;
      if (a[4]) { Promise.resolve(a[4]()).catch((e) => { if (window.DovaExt) DovaExt.toast(e.message || 'No se pudo abrir', 'error'); }); return; }
      navegar(a[0]);
    }));
  }

  function marcarIcono(ruta) {
    const id = ICONO_DE_RUTA[ruta] || ruta;
    // Barra de pestañas del celular: queda resaltada la sección que está adelante.
    document.querySelectorAll('#mec-movil [data-mov-ir]').forEach((b) => {
      const on = b.dataset.movIr === (ruta || 'dashboard');
      b.classList.toggle('activa', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    document.querySelectorAll('#mec-iconos [data-mec-ir]').forEach((b) => b.classList.toggle('activo', b.dataset.mecIr === id));
  }

  async function dibujarParametros() {
    const dl = document.querySelector('#mec-parametros .mec-param');
    if (!dl) return;
    const u = DOVA.usuarioActual() || {}; const c = DOVA.clinicaActual() || {};
    let caja = '—';
    if (DOVA.tienePermiso && DOVA.tienePermiso('caja.view')) {
      try {
        const e = await DOVA.get('/caja/estado');
        caja = e.elegirSede ? `${e.cajas.filter((k) => k.abierta).length} de ${e.cajas.length} abiertas` : e.abierta ? `Abierta (N.º ${esc(e.caja && e.caja.id)}) · efectivo ${fmtGs(e.efectivoEsperado)}` : 'Cerrada';
      } catch (_e) { caja = 'Sin datos'; }
    }
    dl.innerHTML = `<dt>Usuario</dt><dd>${esc(u.nombre || u.username || '')}</dd>
      <dt>Perfil</dt><dd>${esc(u.rolNombre || u.rol || '')}</dd>
      <dt>Clínica</dt><dd>${esc(c.nombre || '')}</dd>
      <dt>Caja</dt><dd data-mec-caja>${caja}</dd>
      <dt>Fecha y hora</dt><dd data-mec-reloj>${esc(ahoraPy())}</dd>`;
  }

  // Barra de estado: lo que sirve tener a la vista (caja y próximo turno) y el reloj.
  async function dibujarEstado() {
    const f = document.getElementById('mec-estado');
    if (!f) return;
    const puede = (p) => DOVA.tienePermiso && DOVA.tienePermiso(p);
    let caja = ''; let proximo = '';
    if (puede('caja.view')) {
      try { const e = await DOVA.get('/caja/estado'); caja = e.elegirSede ? `Cajas: ${e.cajas.filter((k) => k.abierta).length} de ${e.cajas.length} abiertas` : e.abierta ? `Caja abierta · efectivo ${fmtGs(e.efectivoEsperado)}` : 'Caja cerrada'; } catch (_e) { /* sin dato */ }
    }
    if (puede('agenda.view')) {
      try {
        const ahora = new Date();
        const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
        const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit', hour12: false }).format(ahora);
        const l = await DOVA.get(`/agenda?desde=${hoy}&hasta=${hoy}`);
        const t = (Array.isArray(l) ? l : (l.items || [])).find((x) => String(x.hora_inicio).slice(0, 5) >= hhmm && !['cancelado', 'reprogramado', 'atendido', 'finalizado', 'no_asistio'].includes(x.estado));
        proximo = t ? `Próximo turno ${String(t.hora_inicio).slice(0, 5)} · ${t.paciente_nombre} ${t.paciente_apellido}` : 'Sin más turnos hoy';
      } catch (_e) { /* sin dato */ }
    }
    f.innerHTML = `${caja ? `<span data-mec-est-caja>${esc(caja)}</span>` : ''}${proximo ? `<span data-mec-est-turno>${esc(proximo)}</span>` : ''}<span data-mec-reloj>${esc(ahoraPy())}</span>`;
    // Bandeja de la barra de tareas: la caja con un punto de color; el próximo turno, en el panel del reloj.
    const bc = document.querySelector('[data-win-caja]');
    if (bc) {
      bc.hidden = !caja;
      bc.className = `win-caja ${/abierta/i.test(caja) && !caja.startsWith('Cajas: 0') ? 'abierta' : 'cerrada'}`;
      bc.innerHTML = caja ? `<i aria-hidden="true"></i>${esc(caja.startsWith('Cajas') ? caja : /abierta/i.test(caja) ? 'Caja abierta' : 'Caja cerrada')}` : '';
      bc.title = caja;
    }
    const bp = document.querySelector('[data-win-proximo]');
    if (bp) bp.textContent = proximo;
  }

  // Celular: barra fija abajo con los accesos de todos los días (según permisos) y el menú.
  function dibujarBarraMovil() {
    const shell = document.getElementById('shell-root');
    if (!shell || document.getElementById('mec-movil')) return;
    const enMenu = (r) => !!document.querySelector(`#menu-root [data-ruta="${r}"]`);
    const items = [['dashboard', 'Inicio', 'inicio'], ['agenda', 'Agenda', 'calendario'], ['pacientes', 'Pacientes', 'pacientes'], ['caja', 'Caja', 'efectivo']]
      .filter(([r]) => r === 'dashboard' || enMenu(r));
    const nav = document.createElement('nav');
    nav.id = 'mec-movil'; nav.className = 'mec-movil'; nav.setAttribute('aria-label', 'Accesos rápidos');
    nav.innerHTML = items.map(([r, t, i]) => `<button type="button" data-mov-ir="${r}">${window.DovaIcono ? DovaIcono(i, 20) : ''}<span>${esc(t)}</span></button>`).join('')
      + `<button type="button" data-mov-menu>${window.DovaIcono ? DovaIcono('menu', 20) : ''}<span>Más</span></button>`;
    shell.appendChild(nav);
    nav.querySelectorAll('[data-mov-ir]').forEach((b) => b.addEventListener('click', () => {
      document.body.classList.remove('dova-menu-abierto');
      if (navegar) navegar(b.dataset.movIr);
    }));
    nav.querySelector('[data-mov-menu]').addEventListener('click', () => { const t = document.getElementById('dova-menu-toggle'); if (t) t.click(); });
  }

  // Tablet (táctil, 769 a 1366 px): estilo iPad. El menú queda fijo a la izquierda como
  // lista y cada sección ocupa toda el área de la derecha (ver body.ipad en el CSS).
  let mqTablet = null;
  function vigilarTablet() {
    if (mqTablet) return;
    mqTablet = window.matchMedia('(min-width: 769px) and (max-width: 1366px) and (pointer: coarse)');
    const mqCel = window.matchMedia('(max-width: 768px)');
    const aplicar = () => {
      document.body.classList.toggle('ipad', mqTablet.matches);
      // Celular y tablet: el menú de funciones como lista agrupada de iPhone/iPad.
      document.body.classList.toggle('ios-menu', mqTablet.matches || mqCel.matches);
      const f = document.getElementById('win-filtro');
      if (f) f.placeholder = (mqTablet.matches || mqCel.matches) ? 'Buscar una función' : 'Buscar una función (Agenda, Caja, Cuotas…)';
      window.dispatchEvent(new Event('resize')); // las ventanas abiertas se reubican
    };
    if (mqTablet.addEventListener) { mqTablet.addEventListener('change', aplicar); mqCel.addEventListener('change', aplicar); }
    aplicar();
  }

  // ---------------- Barra de tareas, menú Inicio y bandeja ----------------
  const reloj2 = () => {
    const d = new Date(); const tz = 'America/Asuncion';
    return {
      hora: d.toLocaleTimeString('es-PY', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }),
      fecha: d.toLocaleDateString('es-PY', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }),
      larga: d.toLocaleDateString('es-PY', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }),
    };
  };
  // Logo DOVA (la o abierta de «dova») sobre verde; el maestro está en /iconos/logo.svg.
  const LOGO = '<svg class="win-logo" viewBox="0 0 64 64" width="22" height="22" aria-hidden="true"><defs><mask id="win-logo-o" maskUnits="userSpaceOnUse" x="0" y="0" width="140" height="80"><rect width="140" height="80" fill="#fff"/><path d="M46.4 27H55.6L51 38.5Z" fill="#000"/></mask></defs><rect width="64" height="64" rx="14" fill="currentColor"/><g transform="translate(32 32) scale(1.5) translate(-51 -45)"><circle cx="51" cy="45" r="11.5" fill="none" stroke="#F2F3F1" stroke-width="7" mask="url(#win-logo-o)"/></g></svg>';
  const iniciales = (n) => String(n || '?').replace(/\b(dra?|lic|sr|sra)\.\s*/gi, '').split(/\s+/).filter((x) => /^[\p{L}\d]/u.test(x)).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';

  function abrirInicio(abrir, conTexto) {
    const quiere = typeof abrir === 'boolean' ? abrir : !document.body.classList.contains('dova-menu-abierto');
    document.body.classList.toggle('dova-menu-abierto', quiere);
    const t = document.getElementById('dova-menu-toggle'); if (t) t.setAttribute('aria-expanded', String(quiere));
    if (quiere) {
      cerrarReloj();
      const f = document.getElementById('win-filtro');
      if (f) { if (!conTexto) f.value = ''; filtrar(f.value); if (window.matchMedia('(hover: hover)').matches) setTimeout(() => f.focus(), 30); }
    }
  }
  function filtrar(texto) {
    const panel = document.getElementById('win-inicio');
    if (!panel) return;
    // Sin tildes ni mayúsculas: "cuotas" encuentra "Cuotas", "estadistica" encuentra "Estadísticas".
    const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const q = norm(texto);
    panel.classList.toggle('filtrando', !!q);
    panel.querySelectorAll('#menu-root [data-ruta]').forEach((b) => {
      const fila = b.closest('.dova-submenu-fila');
      const padre = fila ? fila.querySelector('.dova-submenu-padre') : null;
      const ve = !q || norm(b.textContent).includes(q) || (padre && norm(padre.textContent).includes(q));
      b.classList.toggle('win-oculto', !ve);
    });
    panel.querySelectorAll('#menu-root .dova-submenu-fila').forEach((f) => {
      const alguna = !!f.querySelector('.dova-submenu2 [data-ruta]:not(.win-oculto)');
      const padre = f.querySelector('.dova-submenu-padre');
      // La función queda a la vista si coincide ella o alguna de sus pestañas.
      if (padre && alguna) padre.classList.remove('win-oculto');
      f.classList.toggle('win-oculto', !!q && !f.querySelector('[data-ruta]:not(.win-oculto)'));
    });
    panel.querySelectorAll('#menu-root .dova-menu-grupo').forEach((g) => g.classList.toggle('win-oculto', !!q && !g.querySelector('[data-ruta]:not(.win-oculto)')));
    const nada = panel.querySelector('[data-win-nada]');
    if (nada) nada.hidden = !q || !!panel.querySelector('#menu-root [data-ruta]:not(.win-oculto)');
  }

  function armarInicio() {
    if (document.getElementById('win-inicio')) return;
    const menu = document.getElementById('menu-root');
    if (!menu) return;
    const u = DOVA.usuarioActual() || {}; const c = DOVA.clinicaActual() || {};
    const panel = document.createElement('div');
    panel.id = 'win-inicio'; panel.className = 'win-inicio';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Menú Inicio');
    panel.innerHTML = `
      <div class="win-inicio-buscar">${window.DovaIcono ? DovaIcono('buscar', 16) : ''}<input id="win-filtro" type="search" placeholder="Buscar una función (Agenda, Caja, Cuotas…)" autocomplete="off" aria-label="Buscar una función" /></div>
      <div class="win-inicio-cuerpo">
        <div class="win-inicio-titulo"><span>Funciones</span></div>
        <div data-win-menu></div>
        <p class="win-inicio-nada" data-win-nada hidden>No hay ninguna función con ese nombre.</p>
        <div class="win-inicio-titulo win-recientes-titulo"><span>Abiertas hace poco</span></div>
        <div data-win-recientes></div>
      </div>
      <footer class="win-inicio-pie">
        <span class="win-avatar" aria-hidden="true">${esc(iniciales(u.nombre || u.username))}</span>
        <span class="win-usuario"><strong>${esc(u.nombre || u.username || '')}</strong><small>${esc([u.rolNombre || u.rol, c.nombre].filter(Boolean).join(' · '))}</small></span>
        <button type="button" class="win-pie-btn" data-win-config title="Configuración">${window.DovaIcono ? DovaIcono('herramienta', 16) : ''}<span>Configuración</span></button>
        <button type="button" class="win-pie-btn win-salir" data-win-salir title="Salir de DOVA">${window.DovaIcono ? DovaIcono('candado', 16) : ''}<span>Salir</span></button>
      </footer>`;
    document.body.appendChild(panel);
    panel.querySelector('[data-win-menu]').appendChild(menu);
    const rec = document.getElementById('mec-recientes');
    if (rec) panel.querySelector('[data-win-recientes]').appendChild(rec);
    // Íconos en cada función del menú.
    menu.querySelectorAll('[data-ruta]:not([data-sub])').forEach((b) => {
      if (!b.querySelector('.win-ic')) b.insertAdjacentHTML('afterbegin', `<span class="win-ic">${iconoRuta(b.dataset.ruta, 20)}</span>`);
    });
    const filtro = panel.querySelector('#win-filtro');
    filtro.addEventListener('input', () => filtrar(filtro.value));
    filtro.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const b = panel.querySelector('#menu-root [data-ruta]:not(.win-oculto):not(.dova-submenu-padre), #menu-root .dova-submenu2 [data-ruta]:not(.win-oculto)'); if (b) b.click(); }
      if (e.key === 'Escape') abrirInicio(false);
    });
    panel.querySelector('[data-win-config]').addEventListener('click', () => { abrirInicio(false); if (navegar) navegar('configuracion'); });
    panel.querySelector('[data-win-salir]').addEventListener('click', () => { abrirInicio(false); const s = document.getElementById('logout-btn'); if (s) s.click(); });
    // Elegir una función o una ventana reciente cierra el menú.
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ruta]:not(.dova-submenu-padre), [data-mec-rec]');
      if (b) abrirInicio(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.body.classList.contains('dova-menu-abierto')) { abrirInicio(false); const t = document.getElementById('dova-menu-toggle'); if (t) t.focus(); }
      if (e.key === 'Escape') cerrarReloj();
    });
    // Botón Menú: el logo de DOVA (el mismo botón abre el menú en el celular).
    const t = document.getElementById('dova-menu-toggle');
    if (t) {
      t.innerHTML = `${LOGO}<span class="win-inicio-txt">Menú</span>`;
      t.setAttribute('aria-label', 'Menú de funciones'); t.title = 'Menú de funciones'; t.setAttribute('aria-expanded', 'false');
      t.setAttribute('aria-controls', 'win-inicio');
      // El router ya alterna el menú con este botón: solo se sincroniza el resto.
      t.addEventListener('click', () => {
        const f = document.getElementById('win-filtro'); if (f) f.value = ''; // se limpia acá y no después: ya puede estar escribiendo
        setTimeout(() => {
          const abierto = document.body.classList.contains('dova-menu-abierto');
          t.setAttribute('aria-expanded', String(abierto));
          if (abierto) abrirInicio(true, true);
        }, 0);
      });
    }
  }

  function armarBarra() {
    const barra = document.querySelector('.dova-topbar');
    if (!barra || barra.querySelector('.win-anclados')) return;
    const enMenu = (r) => !!document.querySelector(`#menu-root [data-ruta="${r}"]`);
    const anclados = document.createElement('nav');
    anclados.className = 'win-anclados'; anclados.setAttribute('aria-label', 'Anclados');
    anclados.innerHTML = ANCLADOS.filter(enMenu).map((r) => `<button type="button" class="win-anclado" data-win-ir="${r}" title="${esc(etiquetaMenu(r) || r)}" aria-label="${esc(etiquetaMenu(r) || r)}">${iconoRuta(r, 20)}</button>`).join('');
    anclados.addEventListener('click', (e) => { const b = e.target.closest('[data-win-ir]'); if (b && navegar) { abrirInicio(false); navegar(b.dataset.winIr); } });
    const marca = document.getElementById('marca-root');
    if (marca) marca.after(anclados); else barra.prepend(anclados);
    // Ventanas abiertas: la lista de ventanas.js pasa a la barra de tareas.
    const tareas = document.getElementById('dova-tareas');
    if (tareas) anclados.after(tareas);
    // Bandeja: caja y reloj (al tocar el reloj se ve el detalle).
    const bandeja = document.createElement('div');
    bandeja.className = 'win-bandeja';
    bandeja.innerHTML = `<span class="win-caja" data-win-caja hidden></span>
      <button type="button" class="win-reloj" data-win-reloj aria-haspopup="dialog" aria-expanded="false" title="Ver fecha, caja y próximo turno">
        <span data-win-hora></span><span data-win-fecha></span></button>`;
    const salir = document.getElementById('logout-btn');
    if (salir) salir.before(bandeja); else barra.appendChild(bandeja);
    if (salir) { salir.title = 'Salir de DOVA'; salir.innerHTML = `${window.DovaIcono ? DovaIcono('candado', 16) : ''}<span>Salir</span>`; salir.setAttribute('aria-label', 'Salir'); }
    // Campanita y botón de instalar la app dentro de la bandeja.
    const campana = barra.querySelector('.dova-campana'); if (campana) bandeja.prepend(campana);
    // Panel del reloj: parámetros de la sesión.
    const panel = document.createElement('div');
    panel.id = 'win-reloj-panel'; panel.className = 'win-reloj-panel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Fecha y estado');
    panel.innerHTML = '<div class="win-reloj-grande"><strong data-win-hora></strong><span data-win-larga></span></div><div data-win-param></div><p class="win-proximo" data-win-proximo></p>';
    document.body.appendChild(panel);
    const param = document.getElementById('mec-parametros');
    if (param) panel.querySelector('[data-win-param]').appendChild(param);
    bandeja.querySelector('[data-win-reloj]').addEventListener('click', (e) => {
      e.stopPropagation();
      const abrir = panel.hidden;
      abrirInicio(false);
      panel.hidden = !abrir;
      bandeja.querySelector('[data-win-reloj]').setAttribute('aria-expanded', String(abrir));
      if (abrir) dibujarParametros();
    });
    document.addEventListener('click', (e) => { if (!panel.hidden && !panel.contains(e.target)) cerrarReloj(); });
    actualizarReloj();
  }
  function cerrarReloj() {
    const p = document.getElementById('win-reloj-panel'); if (!p || p.hidden) return;
    p.hidden = true;
    const b = document.querySelector('[data-win-reloj]'); if (b) b.setAttribute('aria-expanded', 'false');
  }
  function actualizarReloj() {
    const r = reloj2();
    document.querySelectorAll('[data-win-hora]').forEach((x) => { x.textContent = r.hora; });
    document.querySelectorAll('[data-win-fecha]').forEach((x) => { x.textContent = r.fecha; });
    document.querySelectorAll('[data-win-larga]').forEach((x) => { x.textContent = r.larga.charAt(0).toUpperCase() + r.larga.slice(1); });
  }

  function dibujarRecientes() {
    const ol = document.querySelector('#mec-recientes .mec-recientes-lista');
    if (!ol) return;
    const l = leer();
    ol.innerHTML = l.length ? l.map((v, i) => `<li><button type="button" class="mec-reciente" data-mec-rec="${i}">${esc(v.titulo)}</button><span class="mec-hora">${esc(v.hora)}</span></li>`).join('')
      : '<li class="mec-vacio">Todavía no abriste ninguna función.</li>';
    ol.querySelectorAll('[data-mec-rec]').forEach((b) => b.addEventListener('click', () => {
      const v = leer()[Number(b.dataset.mecRec)];
      if (v && navegar) navegar(v.ruta, v.params || undefined);
    }));
  }

  function anotar(ruta, params) {
    const base = etiquetaMenu(ruta);
    if (!base) return;
    const hora = new Date().toLocaleTimeString('es-PY', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit', hour12: false });
    const clave = `${ruta}/${params || ''}`;
    const poner = (titulo) => {
      const l = leer().filter((v) => `${v.ruta}/${v.params || ''}` !== clave);
      l.unshift({ ruta, params: params || null, titulo: String(titulo).slice(0, 80), hora });
      guardar(l.slice(0, MAX));
      dibujarRecientes();
    };
    poner(base);
    // La ficha de un paciente: cuando carga, se usa su nombre como título.
    if (params) {
      setTimeout(() => {
        if (location.hash.replace('#', '') !== `${ruta}/${params}`) return;
        const h = document.querySelector('#main-root h2, #main-root h1');
        if (h && h.textContent.trim()) poner(`${base}: ${h.textContent.trim()}`);
      }, 1500);
    }
  }

  document.addEventListener('dova:entrar', (e) => {
    if (enVentana()) return;
    navegar = e.detail && e.detail.navegar;
    dibujarIconos();
    document.body.classList.add('win');
    // Dueño de DOVA: en su panel solo se ve Plataforma; adentro de una clínica, la barra para volver.
    const modoSoporte = window.DovaSoporte ? DovaSoporte.modo() : null;
    document.body.classList.toggle('modo-panel', modoSoporte === 'panel');
    if (modoSoporte === 'clinica') DovaSoporte.barra();
    try { const av = sessionStorage.getItem('dova-aviso'); if (av) { sessionStorage.removeItem('dova-aviso'); setTimeout(() => DovaAyudantes.toast(av, 'info'), 600); } } catch (_e) { /* */ }
    armarInicio();
    armarBarra();
    dibujarParametros();
    dibujarEstado();
    dibujarBarraMovil();
    dibujarRecientes();
    vigilarTablet();
    const actual = escritorio() ? 'dashboard' : ((location.hash.replace('#', '').split('/')[0]) || 'dashboard');
    marcarIcono(actual);
    if (escritorio()) { const m = document.getElementById('main-root'); if (m) m.dataset.ventana = 'Inicio'; }
    clearInterval(reloj);
    let vueltas = 0;
    reloj = setInterval(() => {
      vueltas += 1;
      if (vueltas % 120 === 0) dibujarEstado(); // caja y próximo turno al día (cada 2 minutos)
      const t = ahoraPy();
      document.querySelectorAll('[data-mec-reloj]').forEach((x) => { x.textContent = t; });
      if (vueltas % 5 === 0) actualizarReloj();
    }, 1000);
  });
  // Con ventanas: queda marcado el ícono de la ventana que está adelante.
  document.addEventListener('dova:ventana', (e) => { if (!enVentana()) marcarIcono((e.detail || {}).ruta); });
  document.addEventListener('dova:navegar', (e) => {
    if (enVentana()) return;
    const { ruta, params } = e.detail || {};
    if (escritorio()) {
      // Con ventanas: Inicio queda de fondo; solo se anota la ventana abierta.
      anotar(ruta, params);
      if (ruta === 'caja') dibujarParametros();
      return;
    }
    marcarIcono(ruta);
    anotar(ruta, params);
    // Título de la "ventana" para las pantallas que no traen uno propio (ej. la ficha).
    const m = document.getElementById('main-root');
    if (m) m.dataset.ventana = etiquetaMenu(ruta) || '';
    // La caja puede haber cambiado (apertura, cobro, cierre).
    if (ruta === 'caja' || ruta === 'dashboard') dibujarParametros();
  });
}());
