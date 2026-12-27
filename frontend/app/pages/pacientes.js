/* DOVA — Pacientes (Reportes → Pacientes): lista con búsqueda, alta, eliminar e importar desde Excel. */
const DovaPacientes = (() => {
  const { esc, toast, manejarError, abrirModal, fmtGs, fmtFecha, cant } = DovaAyudantes;
  const POR_PAGINA = 50;
  const direccion = ({ q = '', eliminados = false, orden = 'apellido', page = 1 } = {}) => `/pacientes?pageSize=${POR_PAGINA}&page=${page}&resumen=1${orden === 'nuevos' ? '&orden=nuevos' : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}${eliminados ? '&eliminados=true' : ''}`;
  const veTurnos = () => DOVA.tienePermiso('agenda.view'); const veSaldo = () => DOVA.tienePermiso('pagos.view');
  const columnas = () => 4 + (veTurnos() ? 2 : 0) + (veSaldo() ? 1 : 0);

  // ---------------- PACIENTES ----------------
  async function vistaPacientes() {
    const data = await manejarError(() => DOVA.get(direccion()));
    const items = data.data || data.items || data; // tolera las distintas formas de paginación del backend
    const puedeBorrar = DOVA.tienePermiso('pacientes.delete');
    return `
      <h2 class="dova-view-title">Pacientes</h2>
      <div class="dova-toolbar">
        <input id="pacientes-buscar" type="search" placeholder="Buscar por nombre, C.I. o teléfono…" class="dova-input-buscar" autocomplete="off" />
        ${puedeBorrar ? '<button id="btn-ver-eliminados" class="dova-btn-secundario" aria-pressed="false">Ver eliminados</button>' : ''}
        ${window.DovaUnir && DovaUnir.puede() ? '<button id="btn-fichas-repetidas" class="dova-btn-secundario" type="button">Fichas repetidas</button>' : ''}
        ${DOVA.tienePermiso('pacientes.create') && window.DovaImportar ? '<button id="btn-importar-pacientes" class="dova-btn-secundario" type="button">Importar desde Excel</button>' : ''}
        ${DOVA.tienePermiso('pacientes.create') ? '<button id="btn-nuevo-paciente" class="dova-btn-primary">+ Nuevo paciente</button>' : ''}
      </div>
      <p class="dova-nota" id="pacientes-aviso" hidden></p>
      <div class="dova-pac-pie"><span class="dova-nota" id="pacientes-total" aria-live="polite">${textoTotal(items.length, data.total)}</span>
        <label class="dova-pac-orden">Ordenar <select id="pacientes-orden"><option value="apellido">por apellido</option><option value="nuevos">últimos cargados</option></select></label></div>
      <table class="dova-tabla dova-pac-tabla">
        <thead><tr><th>Nombre</th><th>C.I.</th><th>Teléfono</th>${veTurnos() ? '<th>Última visita</th><th>Próximo turno</th>' : ''}${veSaldo() ? '<th class="dova-num">Debe</th>' : ''}<th></th></tr></thead>
        <tbody id="pacientes-tbody">${filasPacientes(items, false)}</tbody>
      </table>
      <p class="dova-pac-mas"><button type="button" class="dova-btn-secundario" id="pacientes-mas" ${items.length < data.total ? '' : 'hidden'}>Ver más</button></p>
      <div id="modal-root"></div>
    `;
  }

  const textoTotal = (hay, total) => (total > hay ? `${Number(hay).toLocaleString('es-PY')} de ${cant(total, 'paciente(s)')}` : cant(total || 0, 'paciente(s)'));
  // «Hoy 15:30», «Mañana 09:00», «03/01/2027 10:00»
  function proximo(t) {
    if (!t) return '-';
    const [f, h] = t.split(' '); const dias = Math.round((new Date(`${f}T12:00:00`) - new Date(`${DovaAyudantes.hoyPy()}T12:00:00`)) / 864e5);
    return `${dias === 0 ? '<strong>Hoy</strong>' : dias === 1 ? 'Mañana' : fmtFecha(f)} ${h}`;
  }
  function filasPacientes(items, eliminados) {
    return (items || []).map((p) => `
            <tr>
              <td class="dova-pac-nombre"><span class="dova-pac-av" aria-hidden="true">${esc(`${String(p.nombre || '').trim().charAt(0)}${String(p.apellido || '').trim().charAt(0)}`.toUpperCase())}</span>${eliminados ? `<span>${esc(p.nombre)} ${esc(p.apellido)}</span>` : `<button type="button" class="dova-pac-ir" data-ver-paciente="${p.id}">${esc(p.nombre)} ${esc(p.apellido)}</button>`}</td>
              <td>${esc(p.ci || '-')}</td>
              <td class="dova-nw">${esc(p.telefono || '-')}</td>
              ${veTurnos() ? `<td class="dova-no-movil">${fmtFecha(p.ultima_visita)}</td><td class="${p.proximo_turno ? 'dova-pac-prox' : 'dova-no-movil'}">${proximo(p.proximo_turno)}</td>` : ''}
              ${veSaldo() ? `<td class="dova-num ${p.saldo > 0 ? 'dova-pac-debe' : 'dova-no-movil'}">${p.saldo > 0 ? fmtGs(p.saldo) : '-'}</td>` : ''}
              <td class="dova-acciones-fila">${eliminados
                ? `<button class="dova-btn-link" data-restaurar-paciente="${p.id}">Restaurar</button>`
                : `<button class="dova-btn-link" data-ver-paciente="${p.id}" aria-label="Abrir la ficha de ${esc(p.nombre)} ${esc(p.apellido)}">Abrir</button>`}</td>
            </tr>`).join('') || `<tr><td colspan="${columnas()}">${eliminados ? 'No hay pacientes eliminados.' : 'No se encontraron pacientes.'}</td></tr>`;
  }

  // Eliminar paciente (solo con permiso pacientes.delete, el admin lo tiene).
  // Es una baja: no se borra su historia clínica ni sus pagos/facturas, y se
  // puede restaurar desde "Ver eliminados".
  async function confirmarEliminarPaciente(id, nombre, alTerminar) {
    let r;
    try { r = await DOVA.get(`/pacientes/${id}/baja-resumen`); } catch (e) { toast(e.message, 'error'); return; }
    const avisos = [
      r.turnosFuturos ? `<li>Se van a <strong>cancelar ${r.turnosFuturos} turno${r.turnosFuturos > 1 ? 's' : ''}</strong> próximo${r.turnosFuturos > 1 ? 's' : ''}.</li>` : '',
      r.cuotasPendientes ? `<li>Tiene <strong>${r.cuotasPendientes} cuota${r.cuotasPendientes > 1 ? 's' : ''} sin pagar</strong>.</li>` : '',
      r.cuentaWeb ? '<li>Se cierra su cuenta en la página web.</li>' : '',
      (r.pagos || r.facturas) ? `<li>Sus ${r.pagos ? `${r.pagos} pago${r.pagos > 1 ? 's' : ''}` : ''}${r.pagos && r.facturas ? ' y ' : ''}${r.facturas ? `${r.facturas} factura${r.facturas > 1 ? 's' : ''}` : ''} se conservan en caja y reportes.</li>` : '',
    ].join('');
    abrirModal(`
      <h3>¿Eliminar a ${esc(nombre)}?</h3>
      <p>Deja de aparecer en Pacientes, en los buscadores y en la agenda.</p>
      ${avisos ? `<ul class="dova-lista-avisos">${avisos}</ul>` : ''}
      <p class="dova-nota">La historia clínica, los pagos y las facturas no se borran (la ley obliga a guardarlos). Si te equivocaste, lo recuperás en Pacientes → "Ver eliminados" → Restaurar.</p>
      <label for="conf-eliminar">Para confirmar, escribí <strong>ELIMINAR</strong></label>
      <input id="conf-eliminar" autocomplete="off" />
      <div class="dova-modal-actions">
        <button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button>
        <button type="button" class="dova-btn-primary dova-btn-peligro-fondo" id="btn-conf-eliminar" disabled>Eliminar paciente</button>
      </div>`);
    const inp = document.getElementById('conf-eliminar'); const btn = document.getElementById('btn-conf-eliminar');
    inp.addEventListener('input', () => { btn.disabled = inp.value.trim().toUpperCase() !== 'ELIMINAR'; });
    inp.focus();
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await DOVA.del(`/pacientes/${id}`);
        document.getElementById('modal-root').innerHTML = '';
        toast(`${nombre} eliminado${res && res.turnosCancelados ? ` · ${DovaAyudantes.cant(res.turnosCancelados, 'turno(s) cancelado(s)')}` : ''}`, 'ok');
        alTerminar();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  function initPacientes(navegarAFicha) {
    const tbody = document.getElementById('pacientes-tbody');
    const buscar = document.getElementById('pacientes-buscar');
    const btnElim = document.getElementById('btn-ver-eliminados');
    const aviso = document.getElementById('pacientes-aviso');
    const orden = document.getElementById('pacientes-orden'); const mas = document.getElementById('pacientes-mas'); const pie = document.getElementById('pacientes-total');
    let eliminados = false; let ultimo = 0; let espera; let pagina = 1;
    // agregar=true suma la página siguiente; si no, vuelve a la primera.
    const cargar = async (agregar) => {
      const n = ++ultimo; const sumar = agregar === true;
      const q = buscar.value.trim(); const pag = sumar ? pagina + 1 : 1;
      try {
        const data = await DOVA.get(direccion({ q, eliminados, orden: orden.value, page: pag }));
        if (n !== ultimo) return; // llegó una búsqueda más nueva
        const filas = filasPacientes(data.data || data.items || data, eliminados);
        if (sumar) { const previas = tbody.rows.length; tbody.insertAdjacentHTML('beforeend', filas); const b = tbody.rows[previas] && tbody.rows[previas].querySelector('button'); if (b) b.focus(); } else tbody.innerHTML = filas;
        pagina = pag; const hay = Math.min(pag * POR_PAGINA, data.total);
        pie.textContent = textoTotal(hay, data.total); mas.hidden = hay >= data.total;
      } catch (e) { toast(e.message, 'error'); }
    };
    mas.addEventListener('click', () => cargar(true)); orden.addEventListener('change', () => cargar());
    buscar.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(() => cargar(), 250); });
    if (window.DovaVivo) DovaVivo.vivo(tbody, ['pacientes'], () => { if (pagina === 1) cargar(); });
    if (btnElim) btnElim.addEventListener('click', () => {
      eliminados = !eliminados;
      btnElim.textContent = eliminados ? 'Ver activos' : 'Ver eliminados';
      btnElim.setAttribute('aria-pressed', String(eliminados));
      aviso.hidden = !eliminados;
      aviso.textContent = 'Pacientes eliminados: no aparecen en la agenda ni en los buscadores. "Restaurar" los vuelve a activar con toda su historia.';
      const nuevoBtn = document.getElementById('btn-nuevo-paciente'); if (nuevoBtn) nuevoBtn.hidden = eliminados;
      if (btnImp) btnImp.hidden = eliminados;
      cargar();
    });
    tbody.addEventListener('click', async (ev) => {
      const ver = ev.target.closest('[data-ver-paciente]');
      if (ver) { navegarAFicha(ver.dataset.verPaciente); return; }
      const res = ev.target.closest('[data-restaurar-paciente]');
      if (res) {
        res.disabled = true;
        try { await DOVA.post(`/pacientes/${res.dataset.restaurarPaciente}/restaurar`, {}); toast('Paciente restaurado', 'ok'); cargar(); } catch (e) { toast(e.message, 'error'); res.disabled = false; }
      }
    });
    const btnRep = document.getElementById('btn-fichas-repetidas');
    if (btnRep) btnRep.addEventListener('click', () => DovaUnir.abrir({ alCambiar: cargar, verFicha: navegarAFicha }));
    const btnImp = document.getElementById('btn-importar-pacientes');
    if (btnImp) btnImp.addEventListener('click', () => DovaImportar.abrir(cargar));
    const btnNuevo = document.getElementById('btn-nuevo-paciente');
    if (btnNuevo) {
      btnNuevo.addEventListener('click', () => {
        abrirModal(`
          <h3>Nuevo paciente</h3>
          <form id="form-nuevo-paciente">
            <label>Nombre</label><input required id="np-nombre" />
            <label>Apellido</label><input required id="np-apellido" />
            <label>C.I.</label><input id="np-ci" />
            <label>Teléfono</label><input id="np-telefono" />
            <div class="dova-modal-actions">
              <button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button>
              <button type="submit" class="dova-btn-primary">Guardar</button>
            </div>
          </form>
        `);
        const formNuevo = document.getElementById('form-nuevo-paciente');
        if (window.DovaRapido && DovaRapido.parecidos) {
          DovaRapido.parecidos(formNuevo, { nombre: '#np-nombre', apellido: '#np-apellido', ci: '#np-ci', tel: '#np-telefono' },
            (id) => { const r = document.getElementById('modal-root'); if (r) r.innerHTML = ''; DovaApp.navegar('paciente', String(id)); });
        }
        formNuevo.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btnG = formNuevo.querySelector('button[type=submit]');
          if (btnG.disabled) return;
          btnG.disabled = true;
          let creado;
          try {
            creado = await manejarError(() => DOVA.post('/pacientes', {
            nombre: document.getElementById('np-nombre').value,
            apellido: document.getElementById('np-apellido').value,
            ci: document.getElementById('np-ci').value || undefined,
            telefono: document.getElementById('np-telefono').value || undefined,
          }));
          } catch (_e) { btnG.disabled = false; return; }
          toast('Paciente creado', 'ok');
          const r = document.getElementById('modal-root'); if (r) r.innerHTML = '';
          if (creado && creado.id) DovaApp.navegar('paciente', String(creado.id)); else location.reload();
        });
      });
    }
  }

  return { vistaPacientes, initPacientes, confirmarEliminarPaciente };
})();
window.DovaPacientes = DovaPacientes;
