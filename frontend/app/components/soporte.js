/* Acceso de soporte del dueño de DOVA (con permiso de la clínica).
   - tarjetaConfiguracion(elMain): en Configuración, el administrador de la clínica habilita el acceso por unas horas o lo quita.
   - barra(): arriba de todo, cuando el dueño está adentro de una clínica («Volver al panel»).
   - modo(): 'panel' (el dueño en su panel), 'clinica' (adentro de una clínica) o null (cualquier otro usuario). */
const DovaSoporte = (() => {
  const { esc, toast } = DovaAyudantes;
  const fmtHasta = (d) => new Date(d).toLocaleString('es-PY', { timeZone: 'America/Asuncion', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false });

  function modo() {
    if (DOVA.soporteActual()) return 'clinica';
    if (!DOVA.tienePermiso('plataforma.manage')) return null;
    let m = null;
    try {
      // ?modo=clinica abre directo el escritorio de su propia clínica (lo mismo que «Ingresar» en su clínica).
      if (new URLSearchParams(location.search).get('modo') === 'clinica') sessionStorage.setItem('dova-modo', 'clinica');
      m = sessionStorage.getItem('dova-modo');
    } catch (_e) { /* */ }
    return m === 'clinica' ? 'clinica' : 'panel';
  }
  // El dueño entra a su propia clínica sin pedir permiso (es suya); a otra, con el permiso de soporte.
  function irAMiClinica() { try { sessionStorage.setItem('dova-modo', 'clinica'); sessionStorage.removeItem('dova-ventanas'); } catch (_e) { /* */ } location.reload(); }
  function volver() {
    if (DOVA.soporteActual()) return DOVA.volverAlPanel();
    try { sessionStorage.setItem('dova-modo', 'panel'); sessionStorage.removeItem('dova-ventanas'); } catch (_e) { /* */ }
    return location.reload();
  }
  async function ingresar(clinica) {
    const propia = (DOVA.clinicaActual() || {}).id === clinica.id;
    if (propia) return irAMiClinica();
    try { await DOVA.entrarComoSoporte(clinica.id); } catch (e) { toast(e.message, 'error'); }
    return null;
  }

  // Barra fija arriba mientras el dueño está adentro de una clínica.
  function barra() {
    if (document.getElementById('dova-soporte-barra')) return;
    const s = DOVA.soporteActual(); const c = DOVA.clinicaActual() || {};
    const div = document.createElement('div');
    div.id = 'dova-soporte-barra'; div.className = 'dova-soporte-barra'; div.setAttribute('role', 'status');
    div.innerHTML = `<span>${window.DovaIcono ? DovaIcono('escudo', 16) : ''}${s
      ? `<span>Estás en <strong>${esc(s.nombre || c.nombre || '')}</strong><span class="dova-no-movil"> como soporte de DOVA${s.hasta ? ` · permiso hasta el ${esc(fmtHasta(s.hasta))}` : ''}. Todo queda en su historial</span>.</span>`
      : `<span>Estás en tu clínica, <strong>${esc(c.nombre || '')}</strong>.</span>`}</span>
      <button type="button" class="dova-btn-secundario" data-soporte-volver>Volver al panel</button>`;
    document.body.prepend(div);
    document.body.classList.add('con-soporte');
    div.querySelector('[data-soporte-volver]').addEventListener('click', volver);
  }

  // Configuración → Acceso de soporte (solo el administrador de la clínica; el soporte, estando adentro, no lo ve).
  async function tarjetaConfiguracion(elMain) {
    if (!DOVA.tienePermiso('clinica.config.manage') || DOVA.soporteActual()) return;
    let e; try { e = await DOVA.get('/soporte/clinica'); } catch (_e) { return; }
    const cont = document.createElement('section');
    cont.className = 'dova-soporte-config';
    const pintar = () => {
      cont.innerHTML = `<h2 class="dova-view-title" style="margin-top:32px">Acceso de soporte</h2>
        <p>Si necesitás ayuda, podés dejar que el soporte de DOVA entre a tu clínica por unas horas para revisar o resolver algo. Ve lo mismo que un administrador. Todo lo que haga queda en el historial de cambios y te avisamos cuando entra.</p>
        ${e.habilitado
          ? `<p>${DovaExt.badge('Habilitado', 'atencion')} Hasta el ${esc(fmtHasta(e.hasta))}.${e.adentro ? ' <strong>El soporte está adentro ahora.</strong>' : ''}</p>
             <p><button type="button" class="dova-btn-secundario dova-btn-peligro" data-soporte-quitar>Quitar el acceso ahora</button></p>`
          : `<p>${DovaExt.badge('No habilitado', 'info')} El soporte de DOVA no puede entrar.</p>
             <div class="dova-soporte-habilitar"><label for="soporte-horas">Habilitar por</label>
               <select id="soporte-horas">${e.opciones.map((h) => `<option value="${h}" ${h === 4 ? 'selected' : ''}>${h === 1 ? '1 hora' : h < 24 ? `${h} horas` : h === 24 ? '1 día' : `${h / 24} días`}</option>`).join('')}</select>
               <button type="button" class="dova-btn-primary" data-soporte-habilitar>Habilitar acceso</button></div>`}`;
      const q = cont.querySelector('[data-soporte-quitar]');
      if (q) q.addEventListener('click', async () => {
        try { e = { ...e, ...(await DOVA.put('/soporte/clinica', { horas: 0 })), adentro: false }; toast('Acceso de soporte quitado', 'ok'); pintar(); } catch (x) { toast(x.message, 'error'); }
      });
      const hb = cont.querySelector('[data-soporte-habilitar]');
      if (hb) hb.addEventListener('click', async () => {
        try { e = { ...e, ...(await DOVA.put('/soporte/clinica', { horas: Number(cont.querySelector('#soporte-horas').value) })) }; toast('Acceso de soporte habilitado', 'ok'); pintar(); } catch (x) { toast(x.message, 'error'); }
      });
    };
    pintar();
    elMain.appendChild(cont);
  }

  return { modo, ingresar, volver, barra, tarjetaConfiguracion, fmtHasta };
})();
window.DovaSoporte = DovaSoporte;
