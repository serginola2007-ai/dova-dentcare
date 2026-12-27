/* Plataforma (solo para el proveedor de DOVA) y "Mi plan" (para cada clínica).
   - seccion(): las clínicas que alquilan DOVA, como clientes. Pestañas: Resumen (números
     del negocio, quién debe, pruebas por vencer, quién no usa), Clínicas (búsqueda, filtro y
     ficha de cada una: contacto, notas internas, uso en números, usuarios, soporte, historial),
     Cobros del mes y Estado del sistema. Nunca muestra datos de pacientes.
   - tarjetaMiPlan(): en Configuración, qué incluye el plan de la clínica. */
const DovaPlataforma = (() => {
  const X = DovaExt;
  const { esc, toast } = X;
  const { fmtGs } = DovaAyudantes;
  const mesActual = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date()).slice(0, 7);


  // Dirección para ingresar a una clínica (ya trae su código) y copia de los datos de acceso.
  const enlaceIngreso = (slug) => `${location.origin}/mecanico/?clinica=${slug}`;
  function copiarAcceso(box, slug, r) {
    box.querySelector('[data-copiar-acceso]').addEventListener('click', async () => {
      const texto = `Acceso a DOVA\nEnlace: ${enlaceIngreso(slug)}\nUsuario: ${r.usuario}\nContraseña temporal: ${r.claveTemporal}\nAl ingresar, DOVA te pide cambiarla.`;
      try { await navigator.clipboard.writeText(texto); toast('Datos copiados', 'ok'); } catch (_e) { toast('No se pudo copiar: anotá los datos', 'error'); }
    });
  }
  const fmtFH = (v) => (v ? (X.fmtFechaHora ? X.fmtFechaHora(v) : String(v)) : 'Nunca');
  const fmtF = (v) => (v ? Vistas.fmtFecha(v) : '-');
  const ACCIONES = {
    clinica_creada: 'Alta de la clínica', clinica_editada: 'Datos o plan cambiados', clinica_plan_cambiado: 'Plan cambiado',
    clinica_suspendida: 'Suspendida', clinica_reactivada: 'Reactivada', clinica_pago_registrado: 'Pago anotado', clinica_pago_eliminado: 'Pago borrado',
    clinica_clave_admin: 'Nueva clave para el administrador', clinica_sesiones_cerradas: 'Sesiones cerradas',
  };
  // Hace cuánto: "hoy", "hace 3 días", "hace 2 meses".
  function haceCuanto(v) {
    if (!v) return 'Nunca entró';
    const d = Math.floor((Date.now() - new Date(v).getTime()) / 864e5);
    if (d <= 0) return 'Hoy'; if (d === 1) return 'Ayer'; if (d < 30) return `Hace ${d} días`;
    const m = Math.floor(d / 30); return m === 1 ? 'Hace 1 mes' : `Hace ${m} meses`;
  }
  function estadoDe(c) {
    if (!c.activa) return X.badge('Suspendida', 'critica');
    if (c.enPrueba) return X.badge(`En prueba hasta ${fmtF(c.pruebaHasta)}`, 'info');
    if (c.mesesAtraso > 0) return X.badge(`Debe ${c.mesesAtraso} ${c.mesesAtraso === 1 ? 'mes' : 'meses'}`, 'atencion');
    return X.badge('Al día', 'ok');
  }

  // ---------------- Sección: pestañas del panel ----------------
  async function seccion(root) {
    const cat = await DOVA.get('/plataforma/catalogo');
    root.innerHTML = `<div class="dova-plat">
      <div class="dova-view-header"><h2 class="dova-view-title">Plataforma</h2></div>
      <div data-subs></div></div>`;
    X.subPestanas(root.querySelector('[data-subs]'), [
      { id: 'resumen', texto: 'Resumen', render: (c) => resumen(c, cat) },
      { id: 'clinicas', texto: 'Clínicas', render: (c) => listaClinicas(c, cat) },
      { id: 'cobros', texto: 'Cobros del mes', render: (c) => cobrosMes(c) },
      { id: 'sistema', texto: 'Estado del sistema', render: (c) => sistemaEn(c) },
    ]);
  }

  // ---------------- Resumen del negocio (inicio del panel) ----------------
  // Saludo y estado del sistema; franja de números; a la izquierda las clínicas que piden
  // atención y "Para hoy" (deben, pruebas por vencer, sin uso); a la derecha planes y cobros.
  function saludo() {
    const u = DOVA.usuarioActual ? DOVA.usuarioActual() : null;
    const nombre = u ? String(u.nombre || u.username || '').trim().split(/\s+/)[0] : '';
    const h = new Date().getHours();
    return `${h < 12 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches'}${nombre ? `, ${esc(nombre)}` : ''}`;
  }
  // Orden de la tabla: primero lo que pide algo (deuda, prueba, sin uso), después las más activas.
  function prioridad(x) {
    if (!x.activa) return 4;
    if (x.mesesAtraso > 0) return 0;
    if (x.enPrueba) return 1;
    if (!x.ultimoIngreso || Date.now() - new Date(x.ultimoIngreso).getTime() > 30 * 864e5) return 2;
    return 3;
  }
  async function resumen(c, cat) {
    const [r, clinicas, sis] = await Promise.all([
      DOVA.get('/plataforma/resumen'),
      DOVA.get('/plataforma/clinicas'),
      DOVA.get('/plataforma/sistema').catch(() => null),
    ]);
    if (!c.isConnected) return;
    const fecha = new Date().toLocaleDateString('es-PY', { weekday: 'long', day: 'numeric', month: 'long' });
    const errores = sis ? sis.ultimosErrores.length : 0;
    const estadoSis = !sis ? 'No se pudo consultar el estado del sistema'
      : !sis.base.ok ? 'La base de datos no responde'
        : errores ? `${errores} error${errores === 1 ? '' : 'es'} reciente${errores === 1 ? '' : 's'} en el sistema` : 'Todo funciona con normalidad';
    const malSis = !sis || !sis.base.ok || errores > 0;

    const reales = clinicas.filter((x) => !x.demo);
    const top = reales.slice().sort((a, b) => prioridad(a) - prioridad(b)
      || new Date(b.ultimoIngreso || 0) - new Date(a.ultimoIngreso || 0)).slice(0, 6);
    const hoy = [
      ...r.conDeuda.map((x) => ({ id: x.id, nombre: x.nombre, tag: X.badge('Debe', 'atencion'), det: `${x.meses} ${x.meses === 1 ? 'mes' : 'meses'} de atraso` })),
      ...r.pruebaPorVencer.map((x) => ({ id: x.id, nombre: x.nombre, tag: X.badge('Prueba', 'info'), det: `Termina el ${fmtF(x.pruebaHasta)}` })),
      ...r.sinUso.map((x) => ({ id: x.id, nombre: x.nombre, tag: '<span class="dova-badge dova-badge-gris">Sin uso</span>', det: x.ultimoIngreso ? `No entra ${haceCuanto(x.ultimoIngreso).toLowerCase()}` : 'Nunca entró' })),
    ].filter((x, i, a) => {
      // Una fila por clínica: si debe y además no entra, se suma al detalle de la deuda.
      const primera = a.findIndex((y) => y.id === x.id);
      if (primera !== i) { a[primera].det += ` · ${x.det.charAt(0).toLowerCase()}${x.det.slice(1)}`; return false; }
      return true;
    });
    const maxPlan = Math.max(1, ...r.porPlan.map((p) => p.cantidad));
    const kpi = (t, v) => `<div class="dova-ext-kpi"><div class="dova-ext-kpi-label">${t}</div><div class="dova-ext-kpi-valor">${v}</div></div>`;

    c.innerHTML = `<div class="dova-plat-inicio">
      <div class="dova-plat-saludo">
        <div><h3>${saludo()}</h3>
          <p><span class="dova-plat-punto ${malSis ? 'mal' : ''}" aria-hidden="true"></span>${esc(fecha.charAt(0).toUpperCase() + fecha.slice(1))} · ${esc(estadoSis)}</p></div>
        <button type="button" class="dova-btn-primary" data-plat-nueva>+ Nueva clínica</button>
      </div>
      <div class="dova-ext-kpis dova-plat-kpis">
        ${kpi(`Clínicas activas${r.suspendidas ? ` · ${r.suspendidas} suspendida${r.suspendidas === 1 ? '' : 's'}` : ''}`, r.activas)}
        ${kpi('En prueba', r.enPrueba)}
        ${kpi('Con deuda', r.conDeuda.length)}
        ${kpi('Sin uso hace 30 días', r.sinUso.length)}
        ${kpi('Pagos este mes', r.pagosMes)}
      </div>
      <div class="dova-plat-res">
        <div class="dova-plat-res-col">
          <section>
            <div class="dova-plat-cab"><h3 class="dova-section-title">Clínicas</h3><button type="button" class="dova-btn-link" data-plat-todas>Ver todas</button></div>
            ${top.length ? `<div class="dova-ext-tabla-wrap"><table class="dova-tabla dova-plat-tabla"><thead><tr><th>Clínica</th><th>Plan</th><th>Estado</th><th>Último ingreso</th></tr></thead><tbody>
              ${top.map((x) => `<tr><td><button type="button" class="dova-btn-link dova-plat-nombre" data-plat-ver="${x.id}">${esc(x.nombre)}</button></td><td>${esc(x.nombrePlan)}</td><td>${estadoDe(x)}</td><td>${esc(haceCuanto(x.ultimoIngreso))}</td></tr>`).join('')}
            </tbody></table></div>` : '<p class="dova-vacio">Todavía no hay clínicas. Agregá la primera con «Nueva clínica».</p>'}
          </section>
          <section>
            <h3 class="dova-section-title">Para hoy</h3>
            ${hoy.length ? `<ul class="dova-plat-hoy">${hoy.map((x) => `<li><span class="dova-plat-hoy-tag">${x.tag}</span><span class="dova-plat-hoy-txt"><strong>${esc(x.nombre)}</strong><span>${esc(x.det)}</span></span><button type="button" class="dova-btn-link" data-plat-ver="${x.id}">Ver ficha</button></li>`).join('')}</ul>`
              : '<p class="dova-vacio">Nada pendiente: todas al día, sin pruebas por vencer y todas usando DOVA.</p>'}
          </section>
        </div>
        <div class="dova-plat-res-col">
          <section>
            <h3 class="dova-section-title">Planes</h3>
            <ul class="dova-plat-planes">${r.porPlan.map((p) => `<li><strong>${esc(p.nombre)}</strong><span class="dova-plat-pista"><span style="width:${Math.round((p.cantidad / maxPlan) * 100)}%"></span></span><span>${p.cantidad} ${p.cantidad === 1 ? 'clínica' : 'clínicas'}</span></li>`).join('')}</ul>
          </section>
        </div>
      </div>
      <p class="dova-nota">Solo ves cuentas, planes y pagos de las clínicas, nunca datos de sus pacientes.${r.demo ? ` ${r.demo} clínica${r.demo === 1 ? '' : 's'} de demostración no se cuentan en estos números.` : ''}</p>
    </div>`;
    c.querySelectorAll('[data-plat-ver]').forEach((b) => b.addEventListener('click', () => ficha(c, b.dataset.platVer, cat, () => resumen(c, cat))));
    c.querySelector('[data-plat-nueva]').addEventListener('click', () => nueva(cat, () => resumen(c, cat)));
    c.querySelector('[data-plat-todas]')?.addEventListener('click', () => {
      const t = c.closest('.dova-plat')?.querySelector('.dova-ext-subtab[data-subtab="clinicas"]');
      if (t) t.click();
    });
  }

  // ---------------- Lista de clínicas con búsqueda y filtro ----------------
  const FILTROS = [['todas', 'Todas'], ['activas', 'Activas'], ['deuda', 'Con deuda'], ['prueba', 'En prueba'], ['suspendidas', 'Suspendidas'], ['ficticias', 'Ficticias'], ['demo', 'Demostración']];
  const pasa = (c, f) => ({ todas: true, activas: c.activa, deuda: c.activa && c.mesesAtraso > 0, prueba: c.enPrueba, suspendidas: !c.activa, ficticias: c.ficticia, demo: c.demo }[f]);
  const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  async function listaClinicas(c, cat, estado = { q: '', f: 'todas' }) {
    const clinicas = await DOVA.get('/plataforma/clinicas');
    c.innerHTML = `
      <div class="dova-plat-barra-herr">
        <input type="search" data-plat-q placeholder="Buscar por nombre, código o contacto" aria-label="Buscar clínica" value="${esc(estado.q)}" />
        <select data-plat-f aria-label="Mostrar">${FILTROS.map(([v, t]) => `<option value="${v}" ${v === estado.f ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <span class="dova-ext-toolbar-botones"><button type="button" class="dova-btn-secundario" data-plat-ficticias>Clínicas ficticias</button><button type="button" class="dova-btn-primary" data-plat-nueva>+ Nueva clínica</button></span>
      </div>
      <div data-plat-tabla></div>`;
    const tabla = c.querySelector('[data-plat-tabla]');
    const pintar = () => {
      const q = sinTildes(estado.q);
      const vis = clinicas.filter((x) => pasa(x, estado.f) && (!q || sinTildes(`${x.nombre} ${x.slug} ${x.contactoNombre || ''} ${x.contactoTelefono || ''}`).includes(q)));
      tabla.innerHTML = vis.length ? `<div class="dova-ext-tabla-wrap"><table class="dova-tabla dova-plat-tabla"><thead><tr><th>Clínica</th><th>Plan</th><th>Mensualidad</th><th>Estado</th><th>Último ingreso</th><th>Acceso</th></tr></thead><tbody>
        ${vis.map((x) => `<tr>
          <td><button type="button" class="dova-btn-link dova-plat-nombre" data-plat-ver="${x.id}">${esc(x.nombre)}</button>${x.demo ? ' <span class="dova-etiqueta">Demostración</span>' : ''}${x.ficticia ? ' <span class="dova-etiqueta">Ficticia</span>' : ''}
            <div class="dova-nota"><code>${esc(x.slug)}</code>${x.contactoNombre ? ` · ${esc(x.contactoNombre)}` : ''}</div></td>
          <td>${esc(x.nombrePlan)}${x.modulosExtra.length || x.modulosQuitar.length ? ' <span class="dova-nota">(ajustado)</span>' : ''}</td>
          <td>${x.mensualidad ? fmtGs(x.mensualidad) : '-'}</td>
          <td>${estadoDe(x)}</td>
          <td>${esc(haceCuanto(x.ultimoIngreso))}</td>
          <td>${x.soporteHasta ? X.badge('Habilitado', 'ok') : '<span class="dova-nota">Sin permiso</span>'}</td></tr>`).join('')}
        </tbody></table></div><p class="dova-nota">${vis.length} de ${clinicas.length} clínicas.</p>` : '<p class="dova-vacio">Ninguna clínica coincide.</p>';
      tabla.querySelectorAll('[data-plat-ver]').forEach((b) => b.addEventListener('click', () => ficha(c, b.dataset.platVer, cat, () => listaClinicas(c, cat, estado))));
    };
    c.querySelector('[data-plat-q]').addEventListener('input', (e) => { estado.q = e.target.value; pintar(); });
    c.querySelector('[data-plat-f]').addEventListener('change', (e) => { estado.f = e.target.value; pintar(); });
    c.querySelector('[data-plat-nueva]').addEventListener('click', () => nueva(cat, () => listaClinicas(c, cat, estado)));
    c.querySelector('[data-plat-ficticias]').addEventListener('click', () => ficticias(() => listaClinicas(c, cat, estado)));
    pintar();
  }

  // ---------------- Ficha de una clínica ----------------
  async function ficha(c, id, cat, volver) {
    c.innerHTML = '<div class="dova-cargando">Cargando…</div>';
    const d = await DOVA.get(`/plataforma/clinicas/${id}`);
    const recargar = () => ficha(c, id, cat, volver);
    // Ingresar: solo si el administrador de la clínica habilitó el acceso de soporte.
    const puedeIngresar = !!d.soporteHasta;
    const textoAcceso = d.soporteHasta ? `Acceso de soporte habilitado hasta el ${DovaSoporte.fmtHasta(d.soporteHasta)}.`
        : 'Para entrar, su administrador tiene que habilitar el acceso en Configuración → Acceso de soporte.';
    const dato = (t, v) => `<div class="dova-plat-dato"><dt>${t}</dt><dd>${v ? esc(v) : '<span class="dova-nota">Sin cargar</span>'}</dd></div>`;
    c.innerHTML = `<div class="dova-plat-ficha">
      <button type="button" class="dova-btn-link" data-plat-volver>&larr; Volver</button>
      <div class="dova-plat-ficha-cab">
        <div><h3 class="dova-plat-ficha-titulo">${esc(d.nombre)}</h3>
          <p class="dova-nota">Ingreso: <a href="${esc(enlaceIngreso(d.slug))}" target="_blank" rel="noopener">${esc(enlaceIngreso(d.slug))}</a>${d.tienePagina ? `<br>Página web: <a href="${esc(`${location.origin}/c/${d.slug}/`)}" target="_blank" rel="noopener">${esc(`${location.origin}/c/${d.slug}/`)}</a>` : ''}</p>
          <p class="dova-nota"><code>${esc(d.slug)}</code> · Plan ${esc(d.nombrePlan)} · ${d.mensualidad ? `${fmtGs(d.mensualidad)} por mes` : 'Sin mensualidad'} · Cliente desde ${fmtF(d.creadaEn)}</p>
          <p>${estadoDe(d)}${d.demo ? ' <span class="dova-etiqueta">Demostración</span>' : ''}${!d.activa && d.motivoSuspension ? ` <span class="dova-nota">${esc(d.motivoSuspension)}</span>` : ''}</p></div>
        <div class="dova-plat-ficha-acc">
          <div class="dova-plat-ingresar"><button type="button" class="dova-btn-primary" data-acc="ingresar" ${puedeIngresar ? '' : 'disabled'}>${window.DovaIcono ? DovaIcono('flecha', 16) : ''} Ingresar a la clínica</button>
            <span class="dova-nota">${esc(textoAcceso)}</span></div>
          <button type="button" class="dova-btn-secundario" data-acc="datos">Editar datos</button>
          <button type="button" class="dova-btn-secundario" data-acc="plan">Plan y módulos</button>
          <button type="button" class="dova-btn-secundario" data-acc="pagos">Pagos</button>
        </div>
      </div>
      <div class="dova-ext-kpis">
        <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${d.uso.pacientes}</div><div class="dova-ext-kpi-label">Pacientes (${d.uso.pacientesNuevos30} nuevos en 30 días)</div></div>
        <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${d.uso.turnos30}</div><div class="dova-ext-kpi-label">Turnos en los últimos 30 días</div></div>
        <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${d.uso.turnosFuturos}</div><div class="dova-ext-kpi-label">Turnos por venir</div></div>
        <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${esc(haceCuanto(d.ultimoIngreso))}</div><div class="dova-ext-kpi-label">Último ingreso · ${d.uso.sesionesAbiertas} sesión${d.uso.sesionesAbiertas === 1 ? '' : 'es'} abierta${d.uso.sesionesAbiertas === 1 ? '' : 's'}</div></div>
      </div>
      <div class="dova-plat-columnas">
        <section><h3 class="dova-section-title">Contacto del cliente</h3><dl class="dova-plat-datos">
          ${dato('Persona', d.contactoNombre)}${dato('Teléfono', d.contactoTelefono)}${dato('Correo', d.contactoCorreo)}
          ${dato('Prueba hasta', d.pruebaHasta ? fmtF(d.pruebaHasta) : '')}</dl>
          ${DovaAyudantes.telWhatsapp(d.contactoTelefono) ? `<p><a class="dova-btn-link" href="https://wa.me/${DovaAyudantes.telWhatsapp(d.contactoTelefono)}" target="_blank" rel="noopener">Escribir por WhatsApp</a></p>` : ''}</section>
        <section><h3 class="dova-section-title">Datos de la clínica</h3><dl class="dova-plat-datos">
          ${dato('RUC', d.ruc)}${dato('Teléfono', d.telefono)}${dato('Correo', d.email)}${dato('Dirección', d.direccion)}</dl>
          <p class="dova-nota">Los carga la clínica en su Configuración.</p></section>
      </div>
      <h3 class="dova-section-title">Notas internas</h3>
      <form class="dova-plat-notas" data-plat-notas>
        <label for="pl-notas" class="dova-nota">Solo las ves vos. Por ejemplo: cómo paga, qué pidió, a quién llamar.</label>
        <textarea id="pl-notas" rows="4" maxlength="4000">${esc(d.notas)}</textarea>
        <div><button type="submit" class="dova-btn-secundario">Guardar notas</button></div>
      </form>
      <h3 class="dova-section-title">Usuarios</h3>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Último ingreso</th><th>Estado</th></tr></thead><tbody>
        ${d.usuarios.map((u) => `<tr><td>${esc(u.nombre)}${u.principal ? ' <span class="dova-etiqueta">Administrador principal</span>' : ''}</td><td><code>${esc(u.usuario)}</code></td><td>${esc(u.rol || '-')}</td><td>${esc(fmtFH(u.ultimoIngreso))}</td>
          <td>${u.activo ? (u.debeCambiarClave ? X.badge('Tiene que cambiar la clave', 'atencion') : X.badge('Activo', 'ok')) : X.badge('Inactivo', 'info')}</td></tr>`).join('')}
      </tbody></table></div>
      <h3 class="dova-section-title">Configuración de la clínica</h3>
      <div class="dova-plat-soporte">
        <div><strong>Nombre, logo, colores, contacto e integraciones</strong><p class="dova-nota">Lo mismo que ve la clínica en su Configuración, más sus propias claves de WhatsApp Business y Pagopar.</p><button type="button" class="dova-btn-primary" data-acc="config">Editar configuración</button></div>
      </div>
      <h3 class="dova-section-title">Soporte</h3>
      <div class="dova-plat-soporte">
        <div><strong>Nueva contraseña para el administrador</strong><p class="dova-nota">Si se olvidó la clave. Genera una temporal, cierra sus sesiones y le pide cambiarla al entrar.</p><button type="button" class="dova-btn-secundario" data-acc="clave">Generar contraseña</button></div>
        <div><strong>Cerrar todas las sesiones</strong><p class="dova-nota">Por ejemplo, si le robaron un equipo. Todos tienen que volver a entrar.</p><button type="button" class="dova-btn-secundario" data-acc="sesiones">Cerrar sesiones</button></div>
        ${d.vacia ? '<div><strong>Datos de ejemplo</strong><p class="dova-nota">Solo en una clínica sin pacientes, para mostrar DOVA.</p><button type="button" class="dova-btn-secundario" data-acc="demo">Cargar datos de ejemplo</button></div>' : ''}
        <div><strong>${d.activa ? 'Suspender la clínica' : 'Reactivar la clínica'}</strong><p class="dova-nota">${d.activa ? 'Nadie de la clínica puede entrar hasta que la reactives. Sus datos no se tocan.' : 'Vuelven a poder entrar enseguida.'}</p>
          <button type="button" class="${d.activa ? 'dova-btn-peligro' : 'dova-btn-primary'}" data-acc="${d.activa ? 'suspender' : 'reactivar'}">${d.activa ? 'Suspender' : 'Reactivar'}</button></div>
      </div>
      <h3 class="dova-section-title">Historial en el panel</h3>
      ${d.historial.length ? `<table class="dova-tabla"><tbody>${d.historial.map((h) => `<tr><td>${esc(fmtFH(h.cuando))}</td><td>${esc(ACCIONES[h.accion] || h.accion)}</td><td class="dova-nota">${esc(h.por || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="dova-vacio">Sin movimientos.</p>'}
    </div>`;
    c.querySelector('[data-plat-volver]').addEventListener('click', () => volver());
    const form = c.querySelector('[data-plat-notas]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await DOVA.put(`/plataforma/clinicas/${id}`, { notas: form.querySelector('textarea').value }); toast('Notas guardadas', 'ok'); } catch (ex) { toast(ex.message, 'error'); }
    });
    const acciones = {
      ingresar: () => DovaSoporte.ingresar(d),
      datos: () => editarDatos(d, recargar),
      config: () => configuracionClinica(c, id, d.nombre, () => ficha(c, id, cat, volver)),
      plan: () => editarPlan(d, cat, recargar),
      pagos: () => pagos(d, recargar),
      demo: () => demo(d, recargar),
      suspender: () => suspender(d, recargar),
      reactivar: async () => { try { await DOVA.post(`/plataforma/clinicas/${id}/reactivar`, {}); toast('Clínica reactivada', 'ok'); recargar(); } catch (ex) { toast(ex.message, 'error'); } },
      clave: () => nuevaClave(d),
      sesiones: () => cerrarSesiones(d, recargar),
    };
    c.querySelectorAll('[data-acc]').forEach((b) => b.addEventListener('click', () => acciones[b.dataset.acc]()));
  }

  // ---------------- Configuración de una clínica (datos, logo, integraciones) ----------------
  async function configuracionClinica(c, id, nombre, volverFicha) {
    c.innerHTML = '<div class="dova-cargando">Cargando…</div>';
    let cfg;
    try { cfg = await DOVA.get(`/plataforma/clinicas/${id}/configuracion`); } catch (e) { c.innerHTML = `<p class="dova-error-text">${esc(e.message)}</p>`; return; }
    c.innerHTML = `<div class="dova-plat-ficha">
      <p><button type="button" class="dova-btn-link" data-plat-volver>← Volver a ${esc(nombre)}</button></p>
      <h3 class="dova-plat-ficha-titulo">Configuración de ${esc(cfg.datos.nombre)}</h3>
      <div data-cfg-subs></div></div>`;
    c.querySelector('[data-plat-volver]').addEventListener('click', () => volverFicha());
    const recargar = (sub) => configuracionClinica(c, id, nombre, volverFicha).then(() => { const b = c.querySelector(`[data-cfg-subs] .dova-ext-subtab[data-subtab="${sub}"]`); if (b) b.click(); });
    X.subPestanas(c.querySelector('[data-cfg-subs]'), [
      { id: 'datos', texto: 'Datos y colores', render: (p) => cfgDatos(p, id, cfg) },
      { id: 'logo', texto: 'Logo', render: (p) => cfgLogo(p, id, cfg, () => recargar('logo')) },
      { id: 'integraciones', texto: 'Integraciones', render: (p) => cfgIntegraciones(p, id, cfg, () => recargar('integraciones')) },
    ]);
  }

  const CAMPOS_CFG = [
    ['nombre', 'Nombre de la clínica', 'text', 150, true], ['ruc', 'RUC', 'text', 40], ['direccion', 'Dirección', 'text', 300],
    ['telefono', 'Teléfono', 'tel', 40], ['whatsapp', 'WhatsApp', 'tel', 40], ['email', 'Correo', 'email', 150],
    ['sitio_web', 'Sitio web', 'url', 300], ['instagram', 'Instagram', 'text', 300], ['facebook', 'Facebook', 'text', 300],
    ['horario_atencion', 'Horario de atención', 'text', 500], ['moneda', 'Moneda', 'text', 10],
  ];
  function cfgDatos(p, id, cfg) {
    const d = cfg.datos;
    const campo = ([k, t, tipo, max, req]) => `<div class="dova-ext-campo"><label for="cfg-${k}">${t}</label><input id="cfg-${k}" name="${k}" type="${tipo}" maxlength="${max}" ${req ? 'required' : ''} value="${esc(d[k] || '')}" /></div>`;
    const color = (k, t) => `<div class="dova-ext-campo"><label for="cfg-${k}">${t}</label><input id="cfg-${k}" name="${k}" type="color" value="${/^#[0-9a-fA-F]{6}$/.test(d[k] || '') ? esc(d[k]) : '#3E7C62'}" /></div>`;
    p.innerHTML = `<form class="dova-ext-modal-form dova-plat-cfg">
      <div class="dova-ext-form-grid">${CAMPOS_CFG.map(campo).join('')}${color('color_primario', 'Color principal')}${color('color_secundario', 'Color secundario')}</div>
      <label class="dova-ext-check"><input type="checkbox" name="actualizarWeb" /> Usar también estos datos de contacto en la página web de la clínica</label>
      <div class="dova-ext-toolbar-botones"><button type="submit" class="dova-btn-primary">Guardar</button></div></form>`;
    const form = p.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cuerpo = {};
      for (const [k] of CAMPOS_CFG) cuerpo[k] = form.elements[k].value.trim();
      cuerpo.color_primario = form.elements.color_primario.value; cuerpo.color_secundario = form.elements.color_secundario.value;
      cuerpo.actualizarWeb = form.elements.actualizarWeb.checked;
      try { const r = await DOVA.put(`/plataforma/clinicas/${id}/configuracion/datos`, cuerpo); Object.assign(cfg, r); toast('Datos guardados', 'ok'); } catch (ex) { toast(ex.message, 'error'); }
    });
  }

  async function cfgLogo(p, id, cfg, recargar) {
    p.innerHTML = `<div class="dova-plat-cfg">
      <p class="dova-nota">Es el logo de los comprobantes y de la página web de la clínica. PNG o JPG de hasta 500 KB.</p>
      <div class="dova-plat-logo">${cfg.tieneLogo ? '<img data-cfg-logo alt="Logo actual" />' : '<span class="dova-nota">Sin logo cargado.</span>'}</div>
      <div class="dova-ext-toolbar-botones">
        <input type="file" accept="image/png,image/jpeg" data-cfg-archivo hidden />
        <button type="button" class="dova-btn-primary" data-cfg-subir>${cfg.tieneLogo ? 'Cambiar logo' : 'Subir logo'}</button>
        ${cfg.tieneLogo ? '<button type="button" class="dova-btn-secundario" data-cfg-quitar>Quitar logo</button>' : ''}
      </div></div>`;
    if (cfg.tieneLogo) {
      try { const r = await DOVA.request(`/plataforma/clinicas/${id}/configuracion/logo`, { raw: true }); if (r.ok) p.querySelector('[data-cfg-logo]').src = URL.createObjectURL(await r.blob()); } catch (_e) { /* */ }
    }
    const archivo = p.querySelector('[data-cfg-archivo]');
    p.querySelector('[data-cfg-subir]').addEventListener('click', () => archivo.click());
    archivo.addEventListener('change', async () => {
      if (!archivo.files[0]) return;
      const datos = new FormData(); datos.append('logo', archivo.files[0]);
      try { await DOVA.postForm(`/plataforma/clinicas/${id}/configuracion/logo`, datos); toast('Logo guardado', 'ok'); recargar(); } catch (e) { toast(e.message, 'error'); }
    });
    const q = p.querySelector('[data-cfg-quitar]');
    if (q) q.addEventListener('click', async () => { try { await DOVA.del(`/plataforma/clinicas/${id}/configuracion/logo`); toast('Logo quitado', 'ok'); recargar(); } catch (e) { toast(e.message, 'error'); } });
  }

  function cfgIntegraciones(p, id, cfg, recargar) {
    const w = cfg.whatsapp; const pp = cfg.pagopar;
    const estado = (propia, servidor) => (propia ? X.badge('Usa sus propias claves', 'ok') : servidor ? X.badge('Usa las del servidor de DOVA', 'info') : X.badge('Sin conectar', 'atencion'));
    p.innerHTML = `<div class="dova-plat-cfg">
      <p class="dova-nota">Si la clínica tiene sus propias cuentas, cargalas acá. Si no, usa las del servidor de DOVA. Los tokens y claves privadas se guardan cifrados y no se vuelven a mostrar: dejá el campo vacío para conservar el que ya está.</p>
      <h4 class="dova-section-title">WhatsApp Business ${estado(w.propia, w.servidor)}</h4>
      ${w.secretoIlegible ? '<p class="dova-error-text">El token guardado no se puede leer (cambió la clave del servidor). Volvé a cargarlo.</p>' : ''}
      <form data-cfg-wa class="dova-ext-modal-form">
        <div class="dova-ext-form-grid">
          <div class="dova-ext-campo"><label for="cfg-wa-num">Identificador del número (Phone number ID)</label><input id="cfg-wa-num" name="numeroId" inputmode="numeric" maxlength="30" value="${esc(w.numeroId)}" placeholder="Ej.: 109876543210987" /></div>
          <div class="dova-ext-campo"><label for="cfg-wa-idioma">Idioma de las plantillas</label><input id="cfg-wa-idioma" name="idioma" maxlength="10" value="${esc(w.idioma)}" placeholder="es" /></div>
        </div>
        <div class="dova-ext-campo"><label for="cfg-wa-token">Token de acceso permanente</label><input id="cfg-wa-token" name="token" type="password" autocomplete="new-password" placeholder="${w.token ? `Guardado (${esc(w.token)}). Dejalo vacío para conservarlo` : 'Pegá el token del usuario del sistema de Meta'}" /></div>
        <div class="dova-ext-toolbar-botones">
          <button type="submit" class="dova-btn-primary">Guardar WhatsApp</button>
          ${w.propia || w.servidor ? '<button type="button" class="dova-btn-secundario" data-cfg-probar>Probar conexión</button>' : ''}
          ${w.propia ? '<button type="button" class="dova-btn-secundario" data-cfg-quitar-wa>Usar las del servidor</button>' : ''}
        </div>
      </form>
      <h4 class="dova-section-title">Pagopar (cobro online) ${estado(pp.propia, pp.servidor)}</h4>
      ${pp.secretoIlegible ? '<p class="dova-error-text">La clave privada guardada no se puede leer (cambió la clave del servidor). Volvé a cargarla.</p>' : ''}
      <form data-cfg-pp class="dova-ext-modal-form">
        <div class="dova-ext-form-grid">
          <div class="dova-ext-campo"><label for="cfg-pp-pub">Clave pública</label><input id="cfg-pp-pub" name="publica" maxlength="200" value="${esc(pp.publica)}" /></div>
          <div class="dova-ext-campo"><label for="cfg-pp-priv">Clave privada</label><input id="cfg-pp-priv" name="privada" type="password" autocomplete="new-password" placeholder="${pp.privada ? `Guardada (${esc(pp.privada)})` : 'Clave privada del comercio'}" /></div>
        </div>
        <p class="dova-nota">En el panel de Pagopar, la URL de respuesta es <code>${esc(location.origin)}/api/cobro-online/aviso/pagopar</code>.</p>
        <div class="dova-ext-toolbar-botones">
          <button type="submit" class="dova-btn-primary">Guardar Pagopar</button>
          ${pp.propia ? '<button type="button" class="dova-btn-secundario" data-cfg-quitar-pp>Usar las del servidor</button>' : ''}
        </div>
      </form></div>`;
    const guardar = async (cuerpo, ok) => {
      try { await DOVA.put(`/plataforma/clinicas/${id}/configuracion/integraciones`, cuerpo); toast(ok, 'ok'); recargar(); } catch (e) { toast(e.message, 'error'); }
    };
    const fw = p.querySelector('[data-cfg-wa]');
    fw.addEventListener('submit', (e) => { e.preventDefault(); guardar({ whatsapp: { numeroId: fw.elements.numeroId.value.trim(), idioma: fw.elements.idioma.value.trim(), token: fw.elements.token.value.trim() } }, 'WhatsApp guardado'); });
    const fp = p.querySelector('[data-cfg-pp]');
    fp.addEventListener('submit', (e) => { e.preventDefault(); guardar({ pagopar: { publica: fp.elements.publica.value.trim(), privada: fp.elements.privada.value.trim() } }, 'Pagopar guardado'); });
    const qw = p.querySelector('[data-cfg-quitar-wa]'); if (qw) qw.addEventListener('click', () => guardar({ whatsapp: { quitar: true } }, 'Ahora usa el WhatsApp del servidor'));
    const qp = p.querySelector('[data-cfg-quitar-pp]'); if (qp) qp.addEventListener('click', () => guardar({ pagopar: { quitar: true } }, 'Ahora usa el Pagopar del servidor'));
    const pr = p.querySelector('[data-cfg-probar]');
    if (pr) {
      pr.addEventListener('click', async () => {
        pr.disabled = true; pr.textContent = 'Probando…';
        try {
          const r = await DOVA.post(`/plataforma/clinicas/${id}/configuracion/probar-whatsapp`, {});
          toast(r.ok ? `Conectado${r.numero ? `: ${r.numero}` : ''}${r.nombre ? ` (${r.nombre})` : ''}` : `No conecta: ${r.error}`, r.ok ? 'ok' : 'error');
        } catch (e) { toast(e.message, 'error'); }
        pr.disabled = false; pr.textContent = 'Probar conexión';
      });
    }
  }

  function editarDatos(d, recargar) {
    const box = X.modal(`Datos de ${d.nombre}`, `<form class="dova-ext-modal-form">
      <div class="dova-ext-campo"><label for="pd-nombre">Nombre de la clínica</label><input id="pd-nombre" required maxlength="150" value="${esc(d.nombre)}" /></div>
      <div class="dova-ext-form-grid">
        <div class="dova-ext-campo"><label for="pd-cn">Persona de contacto</label><input id="pd-cn" maxlength="120" value="${esc(d.contactoNombre || '')}" placeholder="Dueño o administrador" /></div>
        <div class="dova-ext-campo"><label for="pd-ct">Teléfono</label><input id="pd-ct" maxlength="40" inputmode="tel" value="${esc(d.contactoTelefono || '')}" placeholder="0981 123 456" /></div>
        <div class="dova-ext-campo"><label for="pd-cc">Correo</label><input id="pd-cc" type="email" maxlength="150" value="${esc(d.contactoCorreo || '')}" /></div>
        <div class="dova-ext-campo"><label for="pd-pr">Prueba gratis hasta</label><input id="pd-pr" type="date" value="${esc(d.pruebaHasta || '')}" /><span class="dova-nota">Vacío = sin prueba. Mientras dure, no cuenta como deuda.</span></div>
      </div>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Guardar</button></div>
    </form>`);
    const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const v = (s) => form.querySelector(s).value.trim();
      try {
        await DOVA.put(`/plataforma/clinicas/${d.id}`, { nombre: v('#pd-nombre'), contactoNombre: v('#pd-cn'), contactoTelefono: v('#pd-ct'), contactoCorreo: v('#pd-cc'), pruebaHasta: v('#pd-pr') });
        toast('Datos guardados', 'ok'); X.cerrarModal(); recargar();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }

  function nuevaClave(d) {
    const box = X.modal('Nueva contraseña para el administrador', `<form class="dova-ext-modal-form">
      <p>Se genera una contraseña temporal para el administrador principal de <strong>${esc(d.nombre)}</strong>. Se cierran sus sesiones abiertas y al entrar se le pide cambiarla.</p>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Generar contraseña</button></div>
    </form>`);
    const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      try {
        const r = await DOVA.post(`/plataforma/clinicas/${d.id}/clave-admin`, {});
        form.outerHTML = `<div class="dova-plat-clave"><p>Pasale estos datos por un medio seguro:</p>
          <p>Enlace para ingresar: <code>${esc(enlaceIngreso(d.slug))}</code><br>Usuario: <code>${esc(r.usuario)}</code><br>Contraseña temporal: <code>${esc(r.claveTemporal)}</code></p>
          <p class="dova-nota">${esc(r.aviso)}</p><div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-copiar-acceso>Copiar</button><button type="button" class="dova-btn-primary" data-cerrar-modal>Listo</button></div></div>`;
        copiarAcceso(box, d.slug, r);
        box.querySelector('[data-cerrar-modal]').addEventListener('click', () => X.cerrarModal());
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }

  function cerrarSesiones(d, recargar) {
    const box = X.modal('Cerrar todas las sesiones', `<form class="dova-ext-modal-form">
      <p>Todo el personal de <strong>${esc(d.nombre)}</strong> va a tener que volver a entrar con su contraseña.</p>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Cerrar sesiones</button></div>
    </form>`);
    const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      try { const r = await DOVA.post(`/plataforma/clinicas/${d.id}/cerrar-sesiones`, {}); toast(`Sesiones cerradas (${r.usuarios} usuario${r.usuarios === 1 ? '' : 's'})`, 'ok'); X.cerrarModal(); recargar(); } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }

  // ---------------- Cobros del mes ----------------
  async function cobrosMes(c, mes = mesActual()) {
    const r = await DOVA.get(`/plataforma/cobros?mes=${encodeURIComponent(mes)}`);
    c.innerHTML = `
      <div class="dova-plat-barra-herr"><label for="pc-mes">Mes</label><input id="pc-mes" type="month" value="${esc(r.mes)}" /></div>
      <div class="dova-ext-kpis">
        <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${fmtGs(r.esperado)}</div><div class="dova-ext-kpi-label">Esperado</div></div>
        <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${fmtGs(r.cobrado)}</div><div class="dova-ext-kpi-label">Cobrado</div></div>
        <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${r.faltan}</div><div class="dova-ext-kpi-label">Clínicas sin pagar</div></div>
      </div>
      ${r.filas.length ? `<div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Clínica</th><th>Plan</th><th>Mensualidad</th><th>Este mes</th><th></th></tr></thead><tbody>
        ${r.filas.map((f) => `<tr><td>${esc(f.nombre)}${!f.activa ? ` ${X.badge('Suspendida', 'critica')}` : ''}</td><td>${esc(f.plan)}</td><td>${f.mensualidad ? fmtGs(f.mensualidad) : '-'}</td>
          <td>${f.pago ? `${X.badge('Pagado', 'ok')} <span class="dova-nota">${fmtGs(f.pago.monto)} el ${fmtF(f.pago.fechaPago)}${f.pago.nota ? ` · ${esc(f.pago.nota)}` : ''}</span>` : (f.enPrueba ? X.badge('En prueba', 'info') : (f.mensualidad ? X.badge('Falta', 'atencion') : '<span class="dova-nota">Sin mensualidad</span>'))}</td>
          <td>${!f.pago && f.mensualidad && !f.enPrueba ? `<button type="button" class="dova-btn-link" data-pc-anotar="${f.id}">Anotar pago</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="dova-vacio">No hay clínicas para este mes.</p>'}`;
    c.querySelector('#pc-mes').addEventListener('change', (e) => { if (e.target.value) cobrosMes(c, e.target.value); });
    c.querySelectorAll('[data-pc-anotar]').forEach((b) => b.addEventListener('click', async () => {
      const f = r.filas.find((x) => x.id === Number(b.dataset.pcAnotar));
      b.disabled = true;
      try { await DOVA.post(`/plataforma/clinicas/${f.id}/pagos`, { periodo: r.mes, monto: f.mensualidad }); toast(`Pago de ${f.nombre} anotado`, 'ok'); cobrosMes(c, r.mes); } catch (ex) { toast(ex.message, 'error'); b.disabled = false; }
    }));
  }

  const opcionesPlan = (cat, actual) => cat.planes.map((p) => `<option value="${p.clave}" ${p.clave === actual ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('');

  function nueva(cat, recargar) {
    const box = X.modal('Nueva clínica', `<form class="dova-ext-modal-form">
      <div class="dova-ext-campo"><label for="pl-nombre">Nombre de la clínica *</label><input id="pl-nombre" required maxlength="150" /></div>
      <div class="dova-ext-campo"><label for="pl-slug">Código para ingresar *</label><input id="pl-slug" required maxlength="60" pattern="[a-z0-9][a-z0-9\\-]{1,59}" placeholder="ej. sonrisa-luque" autocapitalize="none" /><span class="dova-nota">Minúsculas, números y guiones. Va en su enlace de ingreso y en la dirección de su página web. Después no se cambia.</span></div>
      <div class="dova-ext-campo"><label for="pl-plan">Plan</label><select id="pl-plan">${opcionesPlan(cat, 'esencial')}</select></div>
      <div class="dova-ext-campo"><label for="pl-mens">Mensualidad (Gs.)</label><input id="pl-mens" data-monto type="number" min="0" step="1" value="${cat.planes[0].precio || 0}" /></div>
      <div class="dova-ext-campo"><label for="pl-prueba">Prueba sin costo</label><select id="pl-prueba"><option value="0">Sin prueba</option><option value="1">1 mes</option><option value="2" selected>2 meses</option><option value="3">3 meses</option></select><span class="dova-nota">Mientras dura, la mensualidad no se cuenta como deuda.</span></div>
      <div class="dova-ext-campo"><label for="pl-adm">Nombre de quien administra</label><input id="pl-adm" maxlength="120" placeholder="Administrador" /></div>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Crear clínica</button></div>
    </form>`);
    const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
    // El código sale del nombre y la mensualidad del plan, mientras no se los toque a mano.
    const [nom, cod, plan, mens] = ['nombre', 'slug', 'plan', 'mens'].map((k) => form.querySelector(`#pl-${k}`));
    const tocado = new Set(); [cod, mens].forEach((i) => i.addEventListener('input', () => tocado.add(i)));
    nom.addEventListener('input', () => { if (!tocado.has(cod)) cod.value = nom.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, ''); });
    plan.addEventListener('change', () => { if (!tocado.has(mens)) mens.value = (cat.planes.find((p) => p.clave === plan.value) || {}).precio || 0; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      try {
        const r = await DOVA.post('/plataforma/clinicas', { nombre: form.querySelector('#pl-nombre').value.trim(), slug: form.querySelector('#pl-slug').value.trim().toLowerCase(), plan: form.querySelector('#pl-plan').value, mensualidad: Number(form.querySelector('#pl-mens').value || 0), pruebaMeses: Number(form.querySelector('#pl-prueba').value), adminNombre: form.querySelector('#pl-adm').value.trim() });
        form.outerHTML = `<div class="dova-plat-clave"><p><strong>Clínica creada.</strong> Pasale estos datos a quien la administra:</p>
          <p>Enlace para ingresar: <code>${esc(enlaceIngreso(r.slug))}</code><br>Usuario: <code>${esc(r.usuario)}</code><br>Contraseña temporal: <code>${esc(r.claveTemporal)}</code></p>
          <p class="dova-nota">${esc(r.aviso)}</p><div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-copiar-acceso>Copiar</button><button type="button" class="dova-btn-primary" data-listo>Listo</button></div></div>`;
        copiarAcceso(box, r.slug, r);
        box.querySelector('[data-listo]').addEventListener('click', () => { X.cerrarModal(); recargar(); });
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }

  function editarPlan(c, cat, recargar) {
    const filas = cat.modulos.map((m) => {
      const base = cat.planes.findIndex((p) => p.clave === m.desde);
      return `<tr data-mod="${m.clave}" data-desde="${base}"><td>${esc(m.nombre)}</td><td>${esc((cat.planes[base] || {}).nombre)}</td>
        <td><select data-mod-sel><option value="plan">Según el plan</option><option value="extra">Darle igual</option><option value="quitar">Quitarle</option></select></td></tr>`;
    }).join('');
    const box = X.modal(`Plan de ${c.nombre}`, `<form class="dova-ext-modal-form">
      <div class="dova-ext-form-grid">
        <div class="dova-ext-campo"><label for="pe-plan">Plan</label><select id="pe-plan">${opcionesPlan(cat, c.plan)}</select></div>
        <div class="dova-ext-campo"><label for="pe-mens">Mensualidad (Gs.)</label><input id="pe-mens" data-monto type="number" min="0" step="1" value="${c.mensualidad}" /></div>
      </div>
      <p class="dova-nota">Podés darle a una clínica un módulo de un plan superior, o quitarle uno de su plan, sin cambiarle el plan.</p>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Módulo</th><th>Desde</th><th>Para esta clínica</th></tr></thead><tbody>${filas}</tbody></table></div>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Guardar</button></div>
    </form>`, { ancho: 'ancho' });
    const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
    form.querySelectorAll('tr[data-mod]').forEach((tr) => { tr.querySelector('select').value = c.modulosExtra.includes(tr.dataset.mod) ? 'extra' : (c.modulosQuitar.includes(tr.dataset.mod) ? 'quitar' : 'plan'); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const sel = (v) => [...form.querySelectorAll('tr[data-mod]')].filter((tr) => tr.querySelector('select').value === v).map((tr) => tr.dataset.mod);
      try {
        await DOVA.put(`/plataforma/clinicas/${c.id}`, { plan: form.querySelector('#pe-plan').value, mensualidad: Number(form.querySelector('#pe-mens').value || 0), modulosExtra: sel('extra'), modulosQuitar: sel('quitar') });
        toast('Plan guardado', 'ok'); X.cerrarModal(); recargar();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }

  const cuando = (f) => (f ? esc(X.fmtFechaHora(f)) : '-');
  function copiasHtml(c) {
    if (!c || !c.ultimas.length) return '<p class="dova-nota dova-nota-alerta">Todavía no hay ninguna copia registrada. Los pasos para activarlas están en docs/COPIAS.md.</p>';
    return `<p>${c.alDia ? X.badge('Al día', 'ok') : X.badge('Atrasada', 'critica')} Última copia buena: <strong>${cuando(c.ultimaOk)}</strong>. Última restauración probada: <strong>${cuando(c.ultimaRestauracion)}</strong>.</p>
      <div class="dova-ext-tabla-wrap"><table class="dova-tabla" data-sis-copias><thead><tr><th>Fecha</th><th>Copia</th><th>Restauración</th><th>Contenido</th></tr></thead><tbody>
      ${c.ultimas.map((x) => `<tr><td>${cuando(x.fecha)}</td><td>${x.ok ? X.badge('Hecha', 'ok') : X.badge('Falló', 'critica')}</td><td>${x.restauracion_ok === null ? '-' : x.restauracion_ok ? X.badge('Probada', 'ok') : X.badge('Falló', 'critica')}</td><td>${x.tablas ? `${x.tablas} tablas, ${x.pacientes} pacientes, ${x.turnos} turnos` : `<span class="dova-nota">${esc(x.detalle || '-')}</span>`}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const TAREA = { recordatorios: 'Recordatorios de turnos', cobranza: 'Avisos de cobro', mensajes: 'Mensajes a pacientes', resumen: 'Resumen del día', precios: 'Precios programados', sifen: 'Factura electrónica', copias: 'Control de copias', compromisos: 'Compromisos de pago vencidos', interesados: 'Interesados para contactar', privacidad: 'Pedidos de privacidad', registroApi: 'Limpieza del registro de la API', automatizaciones: 'Reglas de las clínicas', bandeja: 'WhatsApp sin contestar' };
  function tareasHtml(l) {
    if (!l.length) return '<p class="dova-vacio">Todavía no corrió ninguno.</p>';
    return `<div class="dova-ext-tabla-wrap"><table class="dova-tabla" data-sis-tareas><thead><tr><th>Proceso</th><th>Última vez</th><th>Resultado</th></tr></thead><tbody>
      ${l.map((t) => `<tr><td>${esc(TAREA[t.nombre] || t.nombre)}</td><td>${cuando(t.inicio)}</td><td>${t.interrumpida ? X.badge('Se interrumpió', 'atencion') : t.ok === null ? X.badge('En curso', 'info') : t.ok ? X.badge('Bien', 'ok') : `${X.badge(`Falló${t.fallos_seguidos > 1 ? ` ${t.fallos_seguidos} veces` : ''}`, 'critica')} <span class="dova-nota">${esc(t.error || '')}</span>`}</td></tr>`).join('')}</tbody></table></div>`;
  }

  // Estado del sistema: base, versión, memoria, servicios configurados y últimos errores.
  async function sistemaEn(c) {
    c.innerHTML = '<div data-sis>Cargando…</div>';
    const box = c;
    const pintar = async () => {
      const e = await DOVA.get('/plataforma/sistema');
      const si = (v, ok = 'Configurado', no = 'Sin configurar') => (v ? X.badge(ok, 'ok') : X.badge(no, 'atencion'));
      const horas = e.minutosEncendido >= 60 ? `${Math.floor(e.minutosEncendido / 60)} h ${e.minutosEncendido % 60} min` : `${e.minutosEncendido} min`;
      box.querySelector('[data-sis]').innerHTML = `
        <div class="dova-ext-kpis">
          <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${e.base.ok ? 'Responde' : 'Sin respuesta'}</div><div class="dova-ext-kpi-label">Base de datos (${e.base.ms} ms)</div></div>
          <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${esc(horas)}</div><div class="dova-ext-kpi-label">Encendido</div></div>
          <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${e.memoriaMB} MB</div><div class="dova-ext-kpi-label">Memoria</div></div>
          <div class="dova-ext-kpi"><div class="dova-ext-kpi-valor">${e.erroresDesdeInicio}</div><div class="dova-ext-kpi-label">Errores desde que arrancó</div></div>
        </div>
        <p class="dova-nota">Versión <code>${esc(e.version)}</code>. Los errores se borran al reiniciar el servidor; el detalle completo queda en el registro de Render, buscando la referencia.</p>
        <table class="dova-tabla"><tbody>
          <tr><td>WhatsApp automático</td><td>${si(e.whatsapp)}</td></tr>
          <tr><td>Correo electrónico</td><td>${si(e.correo)}</td></tr>
          <tr><td>Avisos al celular (push)</td><td>${si(e.avisosPush)}</td></tr>
          <tr><td>Cobro online (Pagopar)</td><td>${si(e.cobroOnline)}</td></tr>
        </tbody></table>
        <h3 class="dova-section-title">Copias de seguridad</h3>
        ${copiasHtml(e.copias)}
        <h3 class="dova-section-title">Procesos automáticos</h3>
        ${tareasHtml(e.tareas || [])}
        ${(e.clavesIlegibles || []).length ? `<h3 class="dova-section-title">Claves para volver a cargar</h3>
          <p class="dova-nota">Cambió la clave de cifrado del servidor y estas claves ya no se pueden leer. Hasta cargarlas de nuevo, esa función queda sin conectar en esa clínica.</p>
          <table class="dova-tabla" data-sis-claves><tbody>${e.clavesIlegibles.map((x) => `<tr><td>${esc(x.clinica)}</td><td>${esc(x.que.join(', '))}</td></tr>`).join('')}</tbody></table>` : ''}
        <h3 class="dova-section-title">Últimos errores</h3>
        ${e.ultimosErrores.length ? `<div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Cuándo</th><th>Pedido</th><th>Tipo</th><th>Referencia</th></tr></thead><tbody>
          ${e.ultimosErrores.map((x) => `<tr><td>${esc(X.fmtFechaHora ? X.fmtFechaHora(x.fecha) : x.fecha)}</td><td><code>${esc(x.metodo)} ${esc(x.ruta)}</code><div class="dova-nota">${esc(x.mensaje)}</div></td><td>${esc(x.tipo)}</td><td><code>${esc(x.ref)}</code></td></tr>`).join('')}
          </tbody></table></div>` : '<p class="dova-vacio">Sin errores desde el último arranque.</p>'}
        <p><button type="button" class="dova-btn-secundario" data-sis-recargar>Actualizar</button></p>`;
      box.querySelector('[data-sis-recargar]').addEventListener('click', () => pintar().catch(() => {}));
    };
    try { await pintar(); } catch (ex) { box.querySelector('[data-sis]').innerHTML = `<p class="dova-error-text">${esc(ex.message)}</p>`; }
  }

  // Clínicas ficticias completas para mostrar DOVA (se crean de a una: cada una tarda unos segundos).
  async function ficticias(recargar) {
    const lista = await DOVA.get('/plataforma/ficticias');
    const faltan = lista.filter((f) => !f.creada);
    const box = X.modal('Clínicas ficticias', `<form class="dova-ext-modal-form">
      <p>Clínicas inventadas pero completas: odontólogos, pacientes, agenda de las últimas semanas y las próximas, cobros, cuotas, presupuestos, odontogramas, inventario y caja. Aparecen en el panel como clientes, con la etiqueta «Ficticia».</p>
      <table class="dova-tabla"><thead><tr><th>Clínica</th><th>Plan</th><th>Odontólogos</th><th>Pacientes</th><th>Estado</th></tr></thead><tbody>
        ${lista.map((f) => `<tr data-fic="${f.indice}"><td>${esc(f.nombre)}</td><td>${esc(f.plan.charAt(0).toUpperCase() + f.plan.slice(1))}</td><td>${f.odontologos}</td><td>${f.pacientes}</td>
          <td data-fic-estado>${f.creada ? X.badge('Creada', 'ok') : '<span class="dova-nota">Por crear</span>'}</td></tr>`).join('')}
      </tbody></table>
      <p class="dova-nota">Los teléfonos (0900…) y correos son de mentira: nunca se manda ningún mensaje. El acceso de soporte queda habilitado para poder mostrarlas por dentro.</p>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button>
        <button type="submit" class="dova-btn-primary" ${faltan.length ? '' : 'disabled'}>${faltan.length ? `Crear ${faltan.length === lista.length ? 'todas' : `las ${faltan.length} que faltan`}` : 'Ya están todas'}</button></div>
    </form>`, { ancho: 'ancho' });
    const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
    let creadas = 0;
    box.querySelector('[data-cerrar-modal]').addEventListener('click', () => { if (creadas) recargar(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const boton = form.querySelector('[type=submit]'); boton.disabled = true;
      for (const [k, f] of faltan.entries()) {
        boton.textContent = `Creando ${k + 1} de ${faltan.length}…`;
        const celda = form.querySelector(`[data-fic="${f.indice}"] [data-fic-estado]`);
        celda.innerHTML = '<span class="dova-nota">Creando…</span>';
        try {
          const r = await DOVA.post(`/plataforma/ficticias/${f.indice}`, {});
          creadas++;
          celda.innerHTML = r.creada ? `${X.badge('Creada', 'ok')} <span class="dova-nota">${r.turnos} turnos</span>` : X.badge('Creada', 'ok');
        } catch (ex) {
          celda.innerHTML = '<span class="dova-nota">No se pudo</span>';
          err.textContent = ex.message; err.hidden = false; boton.disabled = false; boton.textContent = 'Reintentar'; return;
        }
      }
      boton.textContent = 'Listo';
      toast(`Listo: ${creadas} clínica${creadas === 1 ? '' : 's'} ficticia${creadas === 1 ? '' : 's'} en el panel.`, 'ok');
    });
  }

  // Datos de ejemplo para mostrar DOVA (solo en una clínica sin pacientes).
  function demo(c, recargar) {
    const box = X.modal(`Datos de ejemplo en ${c.nombre}`, `<form class="dova-ext-modal-form">
      <p>Se cargan pacientes, turnos de las últimas semanas y las próximas, cobros, cuotas, presupuestos, odontogramas e inventario, todo inventado. Sirve para mostrar DOVA en una demostración.</p>
      <p class="dova-nota">Los envíos automáticos de esta clínica quedan apagados y los teléfonos de ejemplo (0900…) nunca reciben mensajes. Usalo solo en una clínica de demostración: los datos no se borran después.</p>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Cargar datos de ejemplo</button></div>
    </form>`);
    const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const boton = form.querySelector('[type=submit]'); boton.disabled = true; boton.textContent = 'Cargando… (puede tardar un minuto)';
      try {
        const r = await DOVA.post(`/plataforma/clinicas/${c.id}/demo`, {});
        box.querySelector('form').outerHTML = `<div class="dova-ext-modal-form">
          <p>Listo: ${r.pacientes} pacientes, ${r.turnos} turnos, ${r.pagos} cobros, ${r.presupuestos} presupuestos y ${r.insumos} insumos.</p>
          ${r.usuarios.length ? `<p>Usuarios para mostrar cada rol (código de la clínica <code>${esc(c.slug)}</code>):</p>
          <table class="dova-tabla"><thead><tr><th>Usuario</th><th>Contraseña</th><th>Rol</th></tr></thead><tbody>${r.usuarios.map((u) => `<tr><td><code>${esc(u.usuario)}</code></td><td><code>${esc(u.clave)}</code></td><td>${esc(u.rol === 'recepcion' ? 'Recepción' : 'Odontóloga')}</td></tr>`).join('')}</tbody></table>` : ''}
          <p class="dova-nota">${esc(r.aviso)}</p><div class="dova-modal-actions"><button type="button" class="dova-btn-primary" data-listo>Listo</button></div></div>`;
        box.querySelector('[data-listo]').addEventListener('click', () => { X.cerrarModal(); recargar(); });
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; boton.textContent = 'Cargar datos de ejemplo'; }
    });
  }

  function suspender(c, recargar) {
    const box = X.modal(`Suspender ${c.nombre}`, `<form class="dova-ext-modal-form">
      <p>Nadie de esta clínica va a poder usar DOVA hasta que la reactives. Sus datos no se tocan.</p>
      <div class="dova-ext-campo"><label for="ps-mot">Motivo (lo ven al intentar entrar)</label><input id="ps-mot" maxlength="200" value="Falta de pago" /></div>
      <p class="dova-error-text" data-error hidden></p>
      <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cancelar</button><button type="submit" class="dova-btn-primary">Suspender</button></div>
    </form>`);
    const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      try { await DOVA.post(`/plataforma/clinicas/${c.id}/suspender`, { motivo: form.querySelector('#ps-mot').value.trim() }); toast('Clínica suspendida', 'ok'); X.cerrarModal(); recargar(); } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }

  async function pagos(c, recargar) {
    const box = X.modal(`Pagos de ${c.nombre}`, '<div data-pg>Cargando…</div>', { ancho: 'ancho' });
    const pintar = async () => {
      const lista = await DOVA.get(`/plataforma/clinicas/${c.id}/pagos`);
      box.querySelector('[data-pg]').innerHTML = `
        <form class="dova-ext-modal-form dova-plat-pago">
          <div class="dova-ext-form-grid">
            <div class="dova-ext-campo"><label for="pg-mes">Mes que paga</label><input id="pg-mes" type="month" required value="${mesActual()}" /></div>
            <div class="dova-ext-campo"><label for="pg-monto">Monto (Gs.)</label><input id="pg-monto" data-monto type="number" min="0" step="1" required value="${c.mensualidad || ''}" /></div>
            <div class="dova-ext-campo"><label for="pg-nota">Nota</label><input id="pg-nota" maxlength="200" placeholder="Transferencia, efectivo…" /></div>
          </div>
          <p class="dova-error-text" data-error hidden></p>
          <div class="dova-modal-actions"><button type="submit" class="dova-btn-primary">Anotar pago</button></div>
        </form>
        ${lista.length ? `<table class="dova-tabla"><thead><tr><th>Mes</th><th>Monto</th><th>Pagó el</th><th>Nota</th><th></th></tr></thead><tbody>${lista.map((p) => `<tr><td>${esc(p.periodo)}</td><td>${fmtGs(p.monto)}</td><td>${esc(Vistas.fmtFecha(p.fecha_pago))}</td><td>${esc(p.nota || '')}</td><td><button type="button" class="dova-btn-link" data-pg-del="${p.id}">Borrar</button></td></tr>`).join('')}</tbody></table>` : '<p class="dova-vacio">Todavía no hay pagos anotados.</p>'}
        <div class="dova-modal-actions"><button type="button" class="dova-btn-secundario" data-cerrar-modal>Cerrar</button></div>`;
      const form = box.querySelector('form'); const err = form.querySelector('[data-error]');
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); err.hidden = true;
        try { await DOVA.post(`/plataforma/clinicas/${c.id}/pagos`, { periodo: form.querySelector('#pg-mes').value, monto: Number(form.querySelector('#pg-monto').value), nota: form.querySelector('#pg-nota').value.trim() }); toast('Pago anotado', 'ok'); await pintar(); } catch (ex) { err.textContent = ex.message; err.hidden = false; }
      });
      box.querySelectorAll('[data-pg-del]').forEach((b) => b.addEventListener('click', async () => {
        try { await DOVA.del(`/plataforma/clinicas/${c.id}/pagos/${b.dataset.pgDel}`); await pintar(); } catch (ex) { toast(ex.message, 'error'); }
      }));
      box.querySelectorAll('[data-cerrar-modal]').forEach((b) => b.addEventListener('click', () => { X.cerrarModal(); recargar(); }));
    };
    try { await pintar(); } catch (ex) { box.querySelector('[data-pg]').innerHTML = `<p class="dova-error-text">${esc(ex.message)}</p>`; }
  }

  // Configuración → "Mi plan": qué incluye y qué no.
  async function tarjetaMiPlan(elMain) {
    let p;
    try { p = await DOVA.get('/clinica/plan'); } catch (_e) { return; }
    const cont = document.createElement('div');
    const faltan = p.modulos.filter((m) => !m.incluido);
    cont.innerHTML = `<h2 class="dova-view-title" style="margin-top:32px">Mi plan</h2>
      <p>Plan <strong>${esc(p.nombrePlan)}</strong>.${faltan.length ? ' Hay funciones que se suman con un plan mayor; consultale al proveedor de DOVA.' : ' Tenés todas las funciones.'}</p>
      <ul class="dova-plan-lista">${p.modulos.map((m) => `<li class="${m.incluido ? 'incluido' : 'no-incluido'}">${esc(m.nombre)} ${m.incluido ? X.badge('Incluido', 'ok') : `<span class="dova-nota">No incluido (desde el plan ${esc(m.nombreDesde)})</span>`}</li>`).join('')}</ul>`;
    elMain.appendChild(cont);
  }

  // Finanzas → Cobro online: estado de la pasarela y los cobros (para volver a consultar los que no avisaron).
  const EST_COBRO = { creado: ['Esperando el pago', 'info'], pagado: ['Pagado', 'ok'], cancelado: ['Cancelado', 'info'], vencido: ['Venció', 'info'], revisar: ['Para revisar', 'critica'] };
  async function cobroOnline(c) {
    const [est, lista] = await Promise.all([DOVA.get('/cobro-online/estado'), DOVA.get('/cobro-online')]);
    const aviso = `${location.origin}/api/cobro-online/aviso/pagopar`;
    c.innerHTML = `<div class="dova-cobro-online">
      <p>El paciente toca <strong>Pagar ahora</strong> en su enlace de pago y paga con tarjeta o QR por la pasarela (${esc(est.proveedor === 'pagopar' ? 'Pagopar' : est.proveedor)}). Cuando la pasarela confirma, DOVA registra el pago en su cuenta y en la caja, solo.</p>
      <p>${est.configurado ? X.badge('Pasarela conectada', 'ok') : X.badge('Pasarela sin conectar', 'atencion')}
        ${est.activo ? X.badge('Activado', 'ok') : X.badge('Apagado', 'info')}
        <button type="button" class="dova-btn-secundario" data-co-toggle ${!est.configurado && !est.activo ? 'disabled' : ''}>${est.activo ? 'Apagar' : 'Activar'}</button></p>
      ${est.configurado ? `<p class="dova-nota">En el panel de Pagopar, la URL de respuesta tiene que ser: <code>${esc(aviso)}</code></p>`
    : '<p class="dova-nota">Para conectarla hace falta una cuenta de comercio en la pasarela y cargar sus claves en el servidor (las claves no se guardan en la base). Pedile ayuda al proveedor de DOVA.</p>'}
      <h3 class="dova-section-title">Cobros</h3>
      ${lista.length ? `<div class="dova-ext-tabla-wrap"><table class="dova-tabla"><thead><tr><th>Paciente</th><th>Cuota</th><th>Monto</th><th>Estado</th><th>Cuándo</th><th></th></tr></thead><tbody>
        ${lista.map((o) => `<tr><td>${esc(o.paciente)}</td><td>${esc(o.cuota)}</td><td>${fmtGs(o.monto)}</td>
          <td>${X.badge(...EST_COBRO[o.estado] || [o.estado, 'info'])}${o.error ? `<div class="dova-nota">${esc(o.error)}</div>` : ''}</td>
          <td>${esc(X.fmtFechaHora(o.pagado || o.creado))}</td>
          <td>${['creado', 'revisar'].includes(o.estado) && est.configurado ? `<button type="button" class="dova-btn-link" data-co-reconsultar="${o.id}">Volver a consultar</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="dova-vacio">Todavía no hay cobros online.</p>'}
      <p class="dova-nota">"Para revisar" = la pasarela cobró pero DOVA no pudo registrar el pago solo (por ejemplo, la cuota ya figuraba pagada). Hay que aplicarlo o devolverlo a mano.</p>
    </div>`;
    const recargar = () => cobroOnline(c);
    c.querySelector('[data-co-toggle]').addEventListener('click', async () => {
      try { await DOVA.put('/cobro-online/estado', { activo: !est.activo }); toast(est.activo ? 'Cobro online apagado' : 'Cobro online activado', 'ok'); recargar(); } catch (e) { toast(e.message, 'error'); }
    });
    c.querySelectorAll('[data-co-reconsultar]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { const r = await DOVA.post(`/cobro-online/${b.dataset.coReconsultar}/reconsultar`, {}); toast(r.estado === 'pagado' ? 'Pago registrado' : 'Consultado: todavía no hay pago', r.estado === 'pagado' ? 'ok' : undefined); recargar(); } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
  }

  return { seccion, tarjetaMiPlan, cobroOnline };
})();
window.DovaPlataforma = DovaPlataforma;

DovaPantallas.registrar('plataforma', { dibujar: (contenedor) => DovaPlataforma.seccion(contenedor) });
