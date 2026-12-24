/* Factura electrónica (SIFEN) en pantalla.
   - DovaSifen.config(caja): Facturación → Configuración → «Factura electrónica (SIFEN)»:
     datos del emisor, CSC, certificado, probar conexión y activar.
   - DovaSifen.bloque(f, recargar): estado en el SIFEN dentro del detalle de una factura
     (CDC, rechazo con su motivo, reenviar, consultar). */
(function () {
  'use strict';
  const { esc, toast, fmtFecha } = DovaAyudantes;
  const X = () => window.DovaExt;
  const ESTADOS = {
    aprobado: ['Aprobada por el SIFEN', 'ok'], pendiente: ['Pendiente de envío', 'atencion'], enviado: ['Enviada, esperando respuesta', 'atencion'],
    rechazado: ['Rechazada por el SIFEN', 'critica'], cancelado: ['Cancelada en el SIFEN', 'info'],
  };

  async function config(caja, alCambiarModo) {
    let e; let geo;
    try { [e, geo] = await Promise.all([DOVA.get('/facturacion/sifen'), DOVA.get('/facturacion/sifen/geografia')]); } catch (err) { caja.innerHTML = `<p class="dova-error-text">${esc(err.message)}</p>`; return; }
    const op = (lista, sel) => lista.map((x) => `<option value="${x.codigo}" ${Number(sel) === x.codigo ? 'selected' : ''}>${esc(x.descripcion)}</option>`).join('');
    const distritos = (dep) => geo.distritos.filter((d) => d.departamento === Number(dep));
    const ciudades = (dis) => geo.ciudades.filter((c) => c.distrito === Number(dis));
    caja.innerHTML = `<h4>Factura electrónica (SIFEN)</h4>
      <div class="dova-sifen-estado">${e.activo ? X().badge(`Activa · ${e.ambiente === 'prod' ? 'producción' : 'ambiente de pruebas'}`, e.ambiente === 'prod' ? 'ok' : 'atencion') : X().badge('Desactivada: se emiten comprobantes internos', 'info')}
        ${e.listo ? '' : `<p class="dova-nota">Para activarla falta: ${esc(e.faltantes.join(', '))}.</p>`}</div>
      <p class="dova-nota">Para emitir facturas electrónicas la clínica tiene que estar habilitada por la DNIT como facturador electrónico, con su timbrado electrónico, el código de seguridad (CSC) que da Marangatu y un certificado digital a nombre de la clínica. RUC, razón social, timbrado y dirección se cargan más arriba, en «Datos del consultorio»; establecimiento y punto, en «Numeración».</p>
      <form data-sifen-form class="dova-precios-form">
        <div><label for="sf-amb">Ambiente</label><select id="sf-amb" name="ambiente"><option value="test" ${e.ambiente !== 'prod' ? 'selected' : ''}>Pruebas (sin valor fiscal)</option><option value="prod" ${e.ambiente === 'prod' ? 'selected' : ''}>Producción</option></select></div>
        <div><label for="sf-tc">Tipo de contribuyente</label><select id="sf-tc" name="tipoContribuyente"><option value="">Elegí</option><option value="1" ${e.tipoContribuyente === 1 ? 'selected' : ''}>Persona física</option><option value="2" ${e.tipoContribuyente === 2 ? 'selected' : ''}>Persona jurídica</option></select></div>
        <div><label for="sf-reg">Régimen (opcional)</label><select id="sf-reg" name="tipoRegimen"><option value="">Ninguno</option>${[[8, 'Régimen contable'], [6, 'Pequeño productor'], [7, 'Mediano productor'], [5, 'Ley N.º 60/90'], [1, 'Turismo'], [2, 'Importador'], [3, 'Exportador'], [4, 'Maquila']].map(([v, t]) => `<option value="${v}" ${e.tipoRegimen === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div><label for="sf-ti">Inicio de vigencia del timbrado</label><input id="sf-ti" type="date" name="timbradoInicio" value="${esc(e.timbradoInicio || '')}" /></div>
        <div><label for="sf-ac">Código de actividad económica</label><input id="sf-ac" name="actividadCodigo" inputmode="numeric" maxlength="8" value="${esc(e.actividadCodigo || '')}" placeholder="Ej.: 86202" /></div>
        <div><label for="sf-ad">Actividad económica</label><input id="sf-ad" name="actividadDescripcion" maxlength="200" value="${esc(e.actividadDescripcion || '')}" placeholder="Como figura en tu RUC" /></div>
        <div><label for="sf-dep">Departamento</label><select id="sf-dep" name="departamento"><option value="">Elegí</option>${op(geo.departamentos.slice().sort((a, b) => a.descripcion.localeCompare(b.descripcion)), e.departamento)}</select></div>
        <div><label for="sf-dis">Distrito</label><select id="sf-dis" name="distrito"><option value="">Elegí</option>${op(distritos(e.departamento), e.distrito)}</select></div>
        <div><label for="sf-ciu">Ciudad</label><select id="sf-ciu" name="ciudad"><option value="">Elegí</option>${op(ciudades(e.distrito), e.ciudad)}</select></div>
        <div><label for="sf-nc">Número de casa</label><input id="sf-nc" name="numeroCasa" inputmode="numeric" maxlength="6" value="${esc(e.numeroCasa || '')}" placeholder="0 si no tiene" /></div>
        <div><label for="sf-idcsc">ID del CSC</label><input id="sf-idcsc" name="idCsc" inputmode="numeric" maxlength="4" value="${esc(e.idCsc || '')}" placeholder="Ej.: 0001" /></div>
        <div><label for="sf-csc">Código de seguridad (CSC)</label><input id="sf-csc" name="csc" autocomplete="off" value="" placeholder="${e.csc ? esc(e.csc) + ' (cargado)' : 'Lo da Marangatu'}" /></div>
        <div class="dova-precios-ancho dova-precios-boton"><button class="dova-btn-primary">Guardar datos de la factura electrónica</button></div>
      </form>
      <form data-sifen-cert class="dova-precios-form">
        <div class="dova-precios-ancho"><strong>Certificado digital</strong> ${e.certificado ? `<span class="dova-nota">${esc(e.certificado.titular || '')} · vence el ${esc(fmtFecha(e.certificado.vence))}</span>` : '<span class="dova-nota">Sin cargar</span>'}</div>
        <div><label for="sf-cert">Archivo .p12 o .pfx</label><input id="sf-cert" type="file" name="certificado" accept=".p12,.pfx,application/x-pkcs12" required /></div>
        <div><label for="sf-clave">Contraseña del certificado</label><input id="sf-clave" type="password" name="clave" autocomplete="new-password" required /></div>
        <div><button class="dova-btn-secundario">${e.certificado ? 'Reemplazar certificado' : 'Cargar certificado'}</button></div>
      </form>
      <div class="dova-fac-acciones">
        <button type="button" class="dova-btn-secundario" data-sifen-probar ${e.certificado ? '' : 'disabled'}>Probar conexión con el SIFEN</button>
        ${e.activo ? '<button type="button" class="dova-btn-secundario dova-ext-peligro" data-sifen-activar="no">Volver a comprobantes internos</button>' : `<button type="button" class="dova-btn-primary" data-sifen-activar="si" ${e.listo ? '' : 'disabled'}>Activar factura electrónica</button>`}
      </div>`;
    const f = caja.querySelector('[data-sifen-form]');
    f.departamento.addEventListener('change', () => { f.distrito.innerHTML = `<option value="">Elegí</option>${op(distritos(f.departamento.value))}`; f.ciudad.innerHTML = '<option value="">Elegí</option>'; });
    f.distrito.addEventListener('change', () => { f.ciudad.innerHTML = `<option value="">Elegí</option>${op(ciudades(f.distrito.value))}`; });
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const d = { ambiente: f.ambiente.value, tipoRegimen: f.tipoRegimen.value || null, actividadCodigo: f.actividadCodigo.value, actividadDescripcion: f.actividadDescripcion.value, numeroCasa: f.numeroCasa.value, timbradoInicio: f.timbradoInicio.value || null, idCsc: f.idCsc.value };
      if (f.tipoContribuyente.value) d.tipoContribuyente = Number(f.tipoContribuyente.value);
      if (f.departamento.value && f.distrito.value && f.ciudad.value) Object.assign(d, { departamento: Number(f.departamento.value), distrito: Number(f.distrito.value), ciudad: Number(f.ciudad.value) });
      if (f.csc.value.trim()) d.csc = f.csc.value.trim();
      if (e.activo && e.ambiente !== d.ambiente && !(await DovaTurnos.confirmar('Cambiar de ambiente', `<p>Las próximas facturas se van a mandar al ambiente de ${d.ambiente === 'prod' ? '<strong>producción</strong> (con valor fiscal)' : 'pruebas (sin valor fiscal)'}.</p>`, 'Cambiar'))) return;
      try { await DOVA.put('/facturacion/sifen', d); toast('Datos guardados', 'ok'); config(caja); } catch (err) { toast(err.message, 'error'); }
    });
    caja.querySelector('[data-sifen-cert]').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const r = await DOVA.postForm('/facturacion/sifen/certificado', new FormData(ev.target));
        toast('Certificado cargado', 'ok');
        if (r.aviso) toast(r.aviso, 'error');
        config(caja);
      } catch (err) { toast(err.message, 'error'); }
    });
    caja.querySelector('[data-sifen-probar]').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try { const r = await DOVA.post('/facturacion/sifen/probar'); toast(r.ok ? `Conexión correcta: ${r.razonSocial || 'RUC encontrado'}${r.facturadorElectronico === 'S' ? ' (facturador electrónico)' : ''}` : `El SIFEN respondió: ${r.mensaje || 'sin datos'}`, r.ok ? 'ok' : 'error'); } catch (err) { toast(err.message, 'error'); } finally { ev.target.disabled = false; }
    });
    const act = caja.querySelector('[data-sifen-activar]');
    if (act) act.addEventListener('click', async () => {
      const si = act.dataset.sifenActivar === 'si';
      const ok = await DovaTurnos.confirmar(si ? 'Activar factura electrónica' : 'Volver a comprobantes internos',
        si ? `<p>Desde ahora cada factura se firma y se manda al SIFEN (${e.ambiente === 'prod' ? '<strong>producción</strong>' : 'ambiente de pruebas'}). Las que ya se emitieron no cambian.</p>` : '<p>Las próximas facturas van a ser comprobantes internos, sin valor fiscal. Las electrónicas ya emitidas no cambian.</p>', si ? 'Activar' : 'Volver');
      if (!ok) return;
      try { await DOVA.post('/facturacion/sifen/activar', { activo: si }); toast(si ? 'Factura electrónica activada' : 'Se emiten comprobantes internos', 'ok'); if (alCambiarModo) alCambiarModo(); else config(caja); } catch (err) { toast(err.message, 'error'); }
    });
  }

  function bloque(f) {
    if (f.tipo !== 'factura_fiscal') return '';
    const [texto, nivel] = ESTADOS[f.sifen_estado] || [f.sifen_estado, 'info'];
    const cdc = f.cdc ? f.cdc.replace(/(\d{4})(?=\d)/g, '$1 ') : null;
    const ev = f.sifen_evento;
    return `<section class="dova-ext-caja dova-sifen-bloque"><h4>SIFEN</h4>
      <p>${X().badge(texto, nivel)} ${f.sifen_respuesta && f.sifen_respuesta.protocolo ? `<span class="dova-nota">Protocolo ${esc(f.sifen_respuesta.protocolo)}</span>` : ''}</p>
      ${cdc ? `<p><span class="dova-nota">CDC</span><br><strong class="dova-sifen-cdc">${esc(cdc)}</strong></p>` : ''}
      ${f.sifen_error ? `<p class="${f.sifen_estado === 'rechazado' ? 'dova-error-text' : 'dova-nota'}">${esc(f.sifen_error)}</p>` : ''}
      ${f.sifen_estado === 'rechazado' && f.estado !== 'anulada' ? '<p class="dova-nota">Corregí los datos del cliente (o anulá la factura) y volvé a enviarla.</p>' : ''}
      ${ev ? `<p class="dova-nota">${ev.tipo === 'cancelacion' ? 'Cancelación' : 'Inutilización del número'}: ${esc(ev.estado || '')}${ev.error ? ` (${esc(ev.error)})` : ''}</p>` : ''}
      <div class="dova-fac-acciones">
        ${['pendiente', 'enviado', 'rechazado'].includes(f.sifen_estado) && f.estado !== 'anulada' && DOVA.tienePermiso('facturacion.crear') ? '<button type="button" class="dova-btn-secundario" data-sifen-reenviar>Enviar de nuevo al SIFEN</button>' : ''}
        ${f.cdc ? '<button type="button" class="dova-btn-link" data-sifen-consultar>Consultar en el SIFEN</button>' : ''}
      </div></section>`;
  }

  function activar(raiz, f, recargar) {
    const r = raiz.querySelector('[data-sifen-reenviar]');
    if (r) r.addEventListener('click', async () => {
      r.disabled = true;
      try { const x = await DOVA.post(`/facturacion/${f.id}/sifen/reenviar`); toast(x.estado === 'aprobado' ? 'Aprobada por el SIFEN' : x.estado === 'rechazado' ? `Rechazada: ${x.mensaje || x.error || ''}` : 'Enviada: se va a reintentar sola si no hay respuesta', x.estado === 'aprobado' ? 'ok' : 'error'); recargar(); } catch (e) { r.disabled = false; toast(e.message, 'error'); }
    });
    const c = raiz.querySelector('[data-sifen-consultar]');
    if (c) c.addEventListener('click', async () => {
      try { const x = await DOVA.post(`/facturacion/${f.id}/sifen/consultar`); toast(x.encontrado ? 'El SIFEN la tiene registrada' : `El SIFEN respondió: ${x.mensaje || 'no la encontró'}`, x.encontrado ? 'ok' : 'error'); recargar(); } catch (e) { toast(e.message, 'error'); }
    });
  }

  const estadoNota = (n) => { const [t, nv] = ESTADOS[n.sifen_estado] || [n.sifen_estado, 'info']; return X().badge(t, nv); };

  window.DovaSifen = { config, bloque, activar, estadoNota };
})();
