/* DOVA — Inicio (queda siempre de fondo en el escritorio).
   - Recepción y administración: saludo, Turnos de hoy y "Para atender" (lo urgente primero).
   - Odontólogo: su día (components/mi-dia.js) y sus pendientes agrupados.
   - Si no hay nada pendiente se ve entera la marca de la clínica. */
const DovaInicio = (() => {
  const { esc, manejarError } = DovaAyudantes;

  // ---------------- DASHBOARD ----------------
  // Inicio limpio: saludo, una línea con el día y una sola lista "Para atender"
  // que muestra únicamente lo que tiene algo pendiente (lo que está en cero no
  // aparece). Las extensiones (seguimiento) suman filas a esa misma lista.
  function saludo(usuario) {
    const h = new Date().getHours();
    // Primer nombre, sin el título ("Dra. Carmen Rodríguez" → "Carmen").
    const palabras = usuario && (usuario.nombre || usuario.username) ? String(usuario.nombre || usuario.username).trim().split(/\s+/) : [];
    const nombre = palabras.find((w) => !/^(dra?|lic|od|odont|prof|sr|sra)\.?$/i.test(w)) || '';
    return `${h < 12 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches'}${nombre ? ', ' + esc(nombre) : ''}`;
  }
  function fechaLarga() {
    const t = new Date().toLocaleDateString('es-PY', { weekday: 'long', day: 'numeric', month: 'long' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  // Una fila de "Para atender". Solo se dibuja si n > 0.
  // nivel: 'urgente' (plata o pacientes en juego), 'aviso' (conviene mirarlo) o nada.
  function filaAtender(n, label, ruta, sub, nivel) {
    if (!n) return '';
    return `<li><button type="button" class="dova-atender-fila" data-ir-ruta="${esc(ruta)}"${sub ? ` data-ir-sub-ruta="${esc(sub)}"` : ''}${nivel ? ` data-nivel="${esc(nivel)}"` : ''}><span class="dova-atender-txt">${esc(label)}</span><span class="dova-atender-n">${Number(n).toLocaleString('es-PY')}</span></button></li>`;
  }
  // Lo urgente arriba, después los avisos y al final lo informativo (las filas pueden venir de varias partes).
  function ordenarAtender(root) {
    const ul = root && root.querySelector('[data-para-atender] .dova-atender-lista');
    if (!ul) return;
    const peso = (li) => { const n = (li.querySelector('[data-nivel]') || {}).dataset; return n && n.nivel === 'urgente' ? 0 : n && n.nivel === 'aviso' ? 1 : 2; };
    Array.from(ul.children).map((li, i) => [li, i]).sort((a, b) => peso(a[0]) - peso(b[0]) || a[1] - b[1]).forEach(([li]) => ul.appendChild(li));
  }
  // Turnos de hoy en Inicio (recepción y administración): hora, paciente, profesional y estado.
  const ESTADO_TURNO = { reservado: 'Reservado', pendiente: 'Pendiente', confirmado: 'Confirmado', en_sala: 'En sala', en_atencion: 'En atención', en_consulta: 'En consulta', atendido: 'Atendido', finalizado: 'Atendido', no_asistio: 'No vino' };
  function seccionHoy() {
    return DOVA.tienePermiso('agenda.view') ? '<section class="dova-inicio-hoy" data-inicio-hoy><h3 class="dova-section-title">Turnos de hoy</h3><div data-hoy-lista><p class="dova-nota">Cargando…</p></div></section>' : '';
  }
  async function cargarHoy(root, irA) {
    const box = root && root.querySelector('[data-inicio-hoy] [data-hoy-lista]');
    if (!box) return;
    const ahora = new Date();
    const hoyIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
    const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit', hour12: false }).format(ahora);
    let lista;
    try { lista = await DOVA.get(`/agenda?desde=${hoyIso}&hasta=${hoyIso}&conSaldo=1`); } catch (_e) { box.innerHTML = '<p class="dova-nota">No se pudo cargar la agenda de hoy.</p>'; return; }
    const turnos = (Array.isArray(lista) ? lista : (lista.items || [])).filter((t) => !['cancelado', 'reprogramado'].includes(t.estado));
    if (!turnos.length) { box.innerHTML = '<p class="dova-nota">No hay turnos para hoy.</p>'; return; }
    const proximo = turnos.find((t) => String(t.hora_inicio).slice(0, 5) >= hhmm && !['atendido', 'finalizado', 'no_asistio'].includes(t.estado));
    const MAX = 10;
    const atendidos = turnos.filter((t) => ['atendido', 'finalizado'].includes(t.estado)).length;
    const fa = root.querySelector('[data-franja-atendidos]'); if (fa) fa.textContent = String(atendidos);
    // Celular: el próximo turno en una tarjeta con lo que se hace al llegar el paciente.
    const tel = proximo ? String(proximo.paciente_telefono || '').replace(/[^\d+]/g, '') : '';
    const puedeLlego = proximo && DOVA.tienePermiso('agenda.edit') && ['reservado', 'confirmado'].includes(proximo.estado) && !proximo.llegada_en;
    const tarjeta = proximo ? `<div class="dova-hoy-proximo dova-solo-movil">
        <p class="dova-ios-grupo">Próximo turno</p>
        <div class="dova-ios-tarjeta">
          <div class="dova-hoy-proximo-cab"><strong class="dova-hoy-proximo-hora">${esc(String(proximo.hora_inicio).slice(0, 5))}</strong>
            <span><strong>${esc(proximo.paciente_nombre)} ${esc(proximo.paciente_apellido)}</strong><span class="dova-nota">${esc(proximo.tratamiento_nombre || proximo.motivo || '')}${(proximo.tratamiento_nombre || proximo.motivo) && proximo.odontologo_nombre ? ' · ' : ''}${esc(proximo.odontologo_nombre || '')}</span></span></div>
          <div class="dova-hoy-proximo-acc">
            ${puedeLlego ? '<button type="button" class="dova-btn-primary" data-hoy-llego>Llegó</button>' : `<button type="button" class="dova-btn-primary" data-hoy-ficha>Ver ficha</button>`}
            ${tel ? `<a class="dova-btn-secundario" href="tel:${esc(tel)}">Llamar</a>` : ''}
          </div>
        </div></div>` : '';
    const rotulo = '<p class="dova-ios-grupo dova-solo-movil">Turnos de hoy</p>';
    // Lo que sigue con cada paciente, sin salir de Inicio: llegó → pasó al sillón → terminó → cobrar.
    const edita = DOVA.tienePermiso('agenda.edit');
    const paso = (t) => {
      if (['reservado', 'confirmado'].includes(t.estado)) {
        if (!edita) return null;
        return t.en_sillon_en ? ['finalizado', 'Terminó', 'Turno terminado'] : t.llegada_en ? ['sillon', 'Pasó al sillón', 'Paciente en consulta'] : ['llegada', 'Llegó', 'Paciente en sala de espera'];
      }
      return t.estado === 'atendido' && t.paciente_debe > 0 && DOVA.tienePermiso('pagos.create') ? ['cobrar', 'Cobrar', ''] : null;
    };
    const hora = (x) => new Date(x).toLocaleTimeString('es-PY', { timeZone: 'America/Asuncion', hour: '2-digit', minute: '2-digit', hour12: false });
    const estadoHoy = (t) => {
      if (['reservado', 'confirmado'].includes(t.estado) && t.en_sillon_en) return `En consulta desde ${hora(t.en_sillon_en)}`;
      if (['reservado', 'confirmado'].includes(t.estado) && t.llegada_en) return `En espera desde ${hora(t.llegada_en)}`;
      if (t.estado === 'atendido' && t.paciente_debe > 0) return `Debe ${DovaAyudantes.fmtGs(t.paciente_debe)}`;
      return t === proximo ? 'Próximo' : ESTADO_TURNO[t.estado] || t.estado || '';
    };
    box.innerHTML = `${tarjeta}${rotulo}<ul class="dova-hoy-lista">${turnos.slice(0, MAX).map((t) => {
      const pasado = String(t.hora_inicio).slice(0, 5) < hhmm || ['atendido', 'finalizado', 'no_asistio'].includes(t.estado);
      const sig = paso(t);
      return `<li${sig ? ' class="con-paso"' : ''}><button type="button" class="dova-hoy-fila${t === proximo ? ' proximo' : ''}${pasado ? ' pasado' : ''}" data-hoy-paciente="${esc(t.paciente_id)}">
        <span class="dova-hoy-hora">${esc(String(t.hora_inicio).slice(0, 5))}</span>
        <span class="dova-hoy-quien"><strong>${esc(t.paciente_nombre)} ${esc(t.paciente_apellido)}</strong><span class="dova-nota">${esc(t.odontologo_nombre || '')}${t.motivo ? ` · ${esc(t.motivo)}` : ''}</span></span>
        <span class="dova-hoy-estado">${esc(estadoHoy(t))}</span></button>${sig ? `<button type="button" class="dova-btn-secundario dova-hoy-paso" data-hoy-paso="${sig[0]}" data-t="${esc(t.id)}" aria-label="${esc(sig[1])}: ${esc(t.paciente_nombre)} ${esc(t.paciente_apellido)}">${sig[1]}</button>` : ''}</li>`;
    }).join('')}</ul>
    <button type="button" class="dova-btn-link" data-hoy-agenda>${turnos.length > MAX ? `Ver los ${turnos.length} en la agenda` : 'Abrir la agenda'}</button>`;
    box.querySelectorAll('[data-hoy-paciente]').forEach((b) => b.addEventListener('click', () => irA('paciente', b.dataset.hoyPaciente)));
    box.querySelector('[data-hoy-agenda]').addEventListener('click', () => irA('agenda'));
    box.querySelectorAll('[data-hoy-paso]').forEach((b) => b.addEventListener('click', async () => {
      const t = turnos.find((x) => String(x.id) === b.dataset.t); const sig = paso(t); const recargar = () => cargarHoy(root, irA);
      if (sig[0] === 'cobrar') { DovaFichaOperativa.modalCobro(t.paciente_id, { alGuardar: recargar }); return; }
      b.disabled = true;
      try { await DOVA.post(`/operaciones/flujo/${t.id}/${sig[0]}`, {}); DovaAyudantes.toast(sig[2], 'ok'); recargar(); } catch (e) { DovaAyudantes.toast(e.message, 'error'); b.disabled = false; }
    }));
    if (window.DovaExt) DovaExt.vivo(box, ['turnos', 'pagos'], () => cargarHoy(root, irA));
    const bf = box.querySelector('[data-hoy-ficha]'); if (bf) bf.addEventListener('click', () => irA('paciente', proximo.paciente_id));
    const bl = box.querySelector('[data-hoy-llego]');
    if (bl) bl.addEventListener('click', async () => {
      bl.disabled = true;
      try { await DOVA.post(`/operaciones/flujo/${proximo.id}/llegada`, {}); DovaAyudantes.toast('Paciente en sala de espera', 'ok'); cargarHoy(root, irA); } catch (e) { DovaAyudantes.toast(e.message, 'error'); bl.disabled = false; }
    });
  }
  function seccionAtender(filas) {
    return `<section class="dova-atender" data-para-atender>
        <h3 class="dova-section-title">Para atender</h3>
        <ul class="dova-atender-lista">${filas}</ul>
        <p class="dova-atender-vacio">Todo al día.</p>
      </section>`;
  }

  // Logo y nombre de la clínica: de fondo y difuminado cuando hay novedades; entero cuando no hay nada.
  const DIENTE_SVG = '<svg viewBox="14 13.5 36 37" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="miter" aria-hidden="true"><path d="M19 19L27 16L32 20L37 16L45 19L47 29L42 41L39 49H35L32 38L29 49H25L22 41L17 29Z"/><path d="M25 25H39"/></svg>';
  function marcaClinica() {
    const c = DOVA.clinicaActual() || {};
    const nombre = String(c.nombre || 'DOVA').trim();
    const texto = esc(nombre);
    return `<div class="dova-inicio-marca atenuada" data-inicio-marca aria-hidden="true"><span>
        <span class="dova-inicio-marca-logo">${DIENTE_SVG}</span>
        <span class="dova-inicio-marca-nombre">${texto}</span>
      </span></div>`;
  }
  // Decide si Inicio está "vacío" (nada para atender) y muestra la marca en su lugar.
  function revisarInicioVacio(root) {
    const marca = root && root.querySelector('[data-inicio-marca]');
    if (!marca) return;
    let vacio; let ocultar = [];
    const miDia = root.querySelector('[data-mi-dia]');
    if (miDia) {
      if (miDia.dataset.turnos === undefined) return; // la agenda todavía carga
      const pend = root.querySelector('.dova-mis-pendientes');
      vacio = miDia.dataset.turnos === '0' && !(pend && pend.querySelector('.dova-atender-fila')) && !miDia.querySelector('.dova-midia-labs');
      ocultar = [pend, miDia.querySelector('.dova-midia-vacio')];
    } else {
      const atender = root.querySelector('[data-para-atender]');
      if (!atender || !atender.dataset.listo) return; // faltan las filas de seguimiento
      vacio = !atender.querySelector('.dova-atender-fila') && !root.querySelector('.dova-puesta');
      ocultar = [atender];
    }
    // Con novedades la marca queda de fondo, difuminada; sin nada, se ve entera.
    marca.classList.toggle('atenuada', !vacio);
    ocultar.forEach((el) => { if (el) el.hidden = vacio; });
  }

  /* Gerente que además atiende: Inicio muestra toda la clínica y puede pasar a su propio día.
     El odontólogo común ve siempre su día. */
  const CLAVE_VISTA = 'dova-inicio-vista';
  function dosVistas() {
    const u = DOVA.usuarioActual();
    return !!(u && u.odontologoId && u.rol === 'gerente');
  }
  function enMiDia() {
    const u = DOVA.usuarioActual();
    if (!u || !u.odontologoId) return false;
    if (!dosVistas()) return true;
    try { return sessionStorage.getItem(CLAVE_VISTA) === 'midia'; } catch (_e) { return false; }
  }
  function selectorVista() {
    if (!dosVistas()) return '';
    const mio = enMiDia();
    return `<div class="dova-cal-vistas dova-inicio-vistas" role="group" aria-label="Qué ver en Inicio"><button type="button" data-inicio-vista="clinica" class="${mio ? '' : 'activo'}" aria-pressed="${!mio}">La clínica</button><button type="button" data-inicio-vista="midia" class="${mio ? 'activo' : ''}" aria-pressed="${mio}">Mi día</button></div>`;
  }
  function initSelectorVista(root, redibujar) {
    root.querySelectorAll('[data-inicio-vista]').forEach((b) => b.addEventListener('click', () => {
      try { sessionStorage.setItem(CLAVE_VISTA, b.dataset.inicioVista); } catch (_e) { /* sin guardar */ }
      redibujar();
    }));
  }

  async function vistaDashboard() {
    const usuario = DOVA.usuarioActual();
    if (enMiDia()) {
      return vistaDashboardOdontologo();
    }
    if (!DOVA.tienePermiso('reportes.view')) {
      return vistaDashboardSinReportes(usuario);
    }
    const a = await manejarError(() => DOVA.get('/reportes/dashboard/alertas'));
    const linea = [fechaLarga(), a.turnosHoy ? `${a.turnosHoy} turno${a.turnosHoy === 1 ? '' : 's'} hoy` : 'Sin turnos hoy',
      a.cajaAbierta ? 'Caja abierta' : '<span class="dova-inicio-alerta">Sin caja abierta</span>'];
    return `
      <div class="dova-inicio">
      <h2 class="dova-view-title dova-inicio-titulo"><span class="dova-no-movil">${saludo(usuario)}</span><span class="dova-solo-movil">Hoy</span></h2>
      <p class="dova-inicio-sub"><span class="dova-no-movil">${linea.join(' · ')}</span><span class="dova-solo-movil">${fechaLarga()}</span></p>
      ${selectorVista()}
      <div class="dova-ios-franja dova-solo-movil" data-inicio-franja>
        <div><span>Turnos hoy</span><strong>${Number(a.turnosHoy || 0)}</strong></div>
        <div><span>Atendidos</span><strong data-franja-atendidos>-</strong></div>
        <div><span>Caja</span><strong class="${a.cajaAbierta ? 'ok' : 'aviso'}">${a.cajaAbierta ? 'Abierta' : 'Cerrada'}</strong></div>
      </div>
      <div class="dova-inicio-cols">
      ${seccionHoy()}
      ${seccionAtender([
        filaAtender(a.cuotasVencidas, 'Cuotas vencidas', 'finanzas', 'deuda', 'urgente'),
        filaAtender(a.stockBajo, 'Insumos por acabarse', 'inventario', 'insumos', 'urgente'),
        filaAtender(a.insumosPorVencer, 'Insumos que vencen en 30 días', 'inventario', 'vencen', 'aviso'),
        filaAtender(a.listaEsperaPendiente, 'Pacientes en lista de espera', 'agenda', 'espera'),
        filaAtender(a.ticketsHelpdeskAbiertos, 'Pedidos de ayuda técnica sin resolver', 'helpdesk', 'aviso'),
      ].join(''))}
      </div>
      ${marcaClinica()}
      </div>
    `;
  }

  // Inicio para roles sin 'reportes.view' (recepción, asistente, helpdesk):
  // saludo, accesos directos en una línea y "Para atender" (lo completa
  // la extensión de seguimiento si el rol lo puede ver).
  function vistaDashboardSinReportes(usuario) {
    const accesos = [
      { ruta: 'agenda', label: 'Agenda', icono: 'calendario' },
      { ruta: 'pacientes', label: 'Pacientes', icono: 'pacientes' },
      { ruta: 'inventario', label: 'Inventario', icono: 'caja' },
      { ruta: 'helpdesk', label: 'Ayuda técnica', icono: 'ticket' },
    ].filter((x) => DOVA.tienePermiso(`${x.ruta}.view`));
    return `
      <div class="dova-inicio">
      <h2 class="dova-view-title dova-inicio-titulo">${saludo(usuario)}</h2>
      <p class="dova-inicio-sub">${fechaLarga()}</p>
      ${accesos.length ? `<div class="dova-inicio-accesos">${accesos.map((x) => `
          <button type="button" class="dova-btn-secundario" data-ir-a="${esc(x.ruta)}">${DovaIcono(x.icono, 16)} ${esc(x.label)}</button>`).join('')}
      </div>` : ''}
      <div class="dova-inicio-cols">
      ${seccionHoy()}
      ${seccionAtender('')}
      </div>
      ${marcaClinica()}
      </div>
    `;
  }

  // Botones de "Para atender" y accesos: se enlazan una sola vez por pantalla.
  function initInicio(irA) {
    cargarHoy(document, irA);
    const atender = document.querySelector('[data-para-atender]');
    if (atender) atender.addEventListener('click', (e) => {
      const f = e.target.closest('[data-ir-ruta]');
      if (!f) return;
      window.DovaSubPendiente = f.dataset.irSubRuta || null;
      Promise.resolve(irA(f.dataset.irRuta)).finally(() => { window.DovaSubPendiente = null; });
    });
    document.querySelectorAll('.dova-inicio-accesos [data-ir-a]').forEach((b) => b.addEventListener('click', () => irA(b.dataset.irA)));
  }

  // Inicio del odontólogo: su agenda (components/mi-dia.js) y, debajo, sus pendientes
  // agrupados en filas que se despliegan solo si se tocan.
  const CATEGORIAS_PENDIENTES = [
    { key: 'evolucionesSinFirmar', label: 'Evoluciones sin firmar' },
    { key: 'consentimientosPendientes', label: 'Consentimientos pendientes' },
    { key: 'recetasPendientes', label: 'Recetas pendientes' },
    { key: 'estudiosPendientes', label: 'Estudios sin resultado' },
    { key: 'controlesVencidos', label: 'Controles después de un tratamiento vencidos' },
    { key: 'derivacionesRecibidas', label: 'Derivaciones recibidas' },
    { key: 'pacientesParaRevisar', label: 'Pacientes para revisar' },
    { key: 'presupuestosPendientes', label: 'Presupuestos sin aceptar' },
    { key: 'pacientesSinProximaCita', label: 'Tratamientos sin próxima cita' },
    { key: 'tratamientosAbiertos', label: 'Tratamientos abiertos' },
  ];
  const MAX_PEND = 15;

  function nombrePaciente(item) {
    return esc((item.paciente_nombre || '') + ' ' + (item.paciente_apellido || ''));
  }
  function textoPendiente(item) {
    return esc(item.nombre || item.tratamiento_nombre || item.procedimiento || (item.medicacion ? `Indicó: ${item.medicacion}` : '') || (item.total !== undefined && item.estado ? `Presupuesto ${item.estado} · Gs. ${Number(item.total).toLocaleString('es-PY')}` : '') || item.motivo || item.detalle || '');
  }

  async function vistaDashboardOdontologo() {
    const pendientes = await manejarError(() => DOVA.get('/pendientes'));
    const cats = CATEGORIAS_PENDIENTES.filter((c) => (pendientes[c.key] || []).length);
    return `
      <div class="dova-inicio">
      <h2 class="dova-view-title dova-inicio-titulo">${saludo(DOVA.usuarioActual())}</h2>
      ${selectorVista()}

      <section class="dova-midia" data-mi-dia><div class="dova-cargando">Preparando tu día…</div></section>

      <section class="dova-atender dova-mis-pendientes">
        <h3 class="dova-section-title">Mis pendientes</h3>
        ${cats.length ? `<ul class="dova-atender-lista">${cats.map((c) => {
          const items = pendientes[c.key];
          return `<li>
            <button type="button" class="dova-atender-fila" data-tab-pend="${c.key}" aria-expanded="false" aria-controls="pend-${c.key}"><span class="dova-atender-txt">${esc(c.label)}</span><span class="dova-atender-n">${items.length}</span></button>
            <div class="dova-atender-panel" id="pend-${c.key}" data-panel-pend="${c.key}" hidden>
              <ul class="dova-lista-simple">${items.slice(0, MAX_PEND).map((item) => `
                <li><button type="button" class="dova-btn-link" data-ir-paciente="${item.paciente_id}">${nombrePaciente(item)}</button>${textoPendiente(item) ? ` — ${textoPendiente(item)}` : ''}</li>`).join('')}
              </ul>
              ${items.length > MAX_PEND ? `<p class="dova-nota">Y ${items.length - MAX_PEND} más.</p>` : ''}
            </div>
          </li>`;
        }).join('')}</ul>` : '<p class="dova-atender-vacio">No tenés pendientes.</p>'}
      </section>
      ${marcaClinica()}
      </div>
    `;
  }

  function initDashboardOdontologo(navegarAConsulta, navegarAFicha) {
    const miDia = document.querySelector('[data-mi-dia]');
    if (miDia && window.DovaMiDia) DovaMiDia.montar(miDia, { navegarAConsulta, navegarAFicha }).catch(() => { miDia.innerHTML = '<p class="dova-nota">No se pudo cargar la agenda del día.</p>'; });
    document.querySelectorAll('[data-tab-pend]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const panel = document.querySelector(`[data-panel-pend="${btn.dataset.tabPend}"]`);
        if (!panel) return;
        panel.hidden = !panel.hidden;
        btn.setAttribute('aria-expanded', String(!panel.hidden));
      });
    });
    document.querySelectorAll('.dova-mis-pendientes [data-ir-paciente]').forEach((btn) => {
      btn.addEventListener('click', () => navegarAFicha(Number(btn.dataset.irPaciente)));
    });
  }

  return { vistaDashboard, enMiDia, initSelectorVista, initInicio, initDashboardOdontologo, ordenarAtender, revisarInicioVacio };
})();
window.DovaInicio = DovaInicio;
