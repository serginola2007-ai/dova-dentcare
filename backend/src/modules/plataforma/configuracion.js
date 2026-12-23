/* Configuración de una clínica desde el panel del dueño de DOVA (sin entrar a la clínica):
   - datos visibles: nombre, colores, contacto, redes, horario, RUC (los mismos de Configuración);
   - logo (el de los comprobantes y la página web);
   - integraciones propias: WhatsApp Business y Pagopar (si no, usa las del servidor).
   Los secretos se guardan cifrados (utils/secretos.js) y nunca se devuelven: solo los últimos 4 caracteres.
   Todo queda en la auditoría de la clínica (sin los secretos). */
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const secretos = require('../../utils/secretos');
const integraciones = require('../../utils/integraciones');
const whatsapp = require('../../utils/whatsapp');
const pagopar = require('../cobro-online/proveedores/pagopar');

const DATOS = ['nombre', 'logo_url', 'favicon_url', 'color_primario', 'color_secundario', 'direccion', 'telefono', 'whatsapp', 'email', 'sitio_web', 'instagram', 'facebook', 'horario_atencion', 'ruc', 'moneda'];
const str = (v) => (v === undefined || v === null ? '' : String(v));
// eslint-disable-next-line no-control-regex
const limpio = (v, max) => str(v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

async function clinica(id) {
  if (!/^\d{1,9}$/.test(String(id))) throw new ApiError(404, 'Clínica no encontrada');
  const c = (await query('SELECT * FROM clinicas WHERE id=$1 AND NOT es_plataforma', [Number(id)])).rows[0];
  if (!c) throw new ApiError(404, 'Clínica no encontrada');
  return c;
}
const comoActor = (actor, cid) => ({ ...actor, nombre: `${actor.nombre} (DOVA)`, clinicaId: cid });

async function obtener(id) {
  const c = await clinica(id);
  const integ = (await query('SELECT * FROM clinica_integraciones WHERE clinica_id=$1', [c.id])).rows[0] || {};
  const logo = (await query('SELECT (logo IS NOT NULL) AS hay FROM facturacion_config WHERE clinica_id=$1', [c.id])).rows[0];
  const token = secretos.descifrar(integ.wa_token_cifrado);
  const privada = secretos.descifrar(integ.pp_privada_cifrada);
  return {
    id: c.id, slug: c.slug,
    datos: Object.fromEntries(DATOS.map((k) => [k, c[k] || ''])),
    tieneLogo: !!(logo && logo.hay),
    whatsapp: {
      propia: !!(token && integ.wa_numero_id),
      numeroId: integ.wa_numero_id || '', idioma: integ.wa_idioma || '',
      token: secretos.enmascarar(token),
      servidor: whatsapp.configurado(),
      secretoIlegible: !!integ.wa_token_cifrado && !token,
    },
    pagopar: {
      propia: !!(integ.pp_publica && privada),
      publica: integ.pp_publica || '',
      privada: secretos.enmascarar(privada),
      servidor: pagopar.configurado(),
      secretoIlegible: !!integ.pp_privada_cifrada && !privada,
    },
    actualizado: integ.actualizado_en || null,
  };
}

async function guardarDatos(id, d, actor) {
  const c = await clinica(id);
  if (!d || typeof d !== 'object') throw new ApiError(400, 'Datos inválidos');
  const campos = Object.fromEntries(DATOS.filter((k) => d[k] !== undefined).map((k) => [k, d[k] === null ? null : str(d[k])]));
  if (!Object.keys(campos).length) throw new ApiError(400, 'No hay nada para cambiar');
  await require('../clinica/clinica.service').actualizar(c.id, { ...campos, actualizarWeb: d.actualizarWeb === true }, comoActor(actor, c.id));
  require('../../middlewares/auth.middleware').olvidarUsuario();
  return obtener(c.id);
}

async function guardarLogo(id, archivo, actor) {
  const c = await clinica(id);
  await require('../facturacion/facturacion.service').guardarLogo(c.id, archivo, comoActor(actor, c.id));
  return obtener(c.id);
}
async function quitarLogo(id, actor) {
  const c = await clinica(id);
  await require('../facturacion/facturacion.service').quitarLogo(c.id, comoActor(actor, c.id));
  return obtener(c.id);
}
async function logo(id) {
  const c = await clinica(id);
  return require('../facturacion/facturacion.service').obtenerLogo(c.id);
}

/* d = { whatsapp: { quitar } | { numeroId, idioma, token? }, pagopar: { quitar } | { publica, privada? } }
   Un token o clave privada vacío deja el que ya estaba guardado. */
async function guardarIntegraciones(id, d, actor) {
  const c = await clinica(id);
  if (!d || typeof d !== 'object') throw new ApiError(400, 'Datos inválidos');
  const previo = (await query('SELECT * FROM clinica_integraciones WHERE clinica_id=$1', [c.id])).rows[0] || {};
  const nuevo = { ...previo };
  const cambios = [];

  if (d.whatsapp && typeof d.whatsapp === 'object') {
    const w = d.whatsapp;
    if (w.quitar === true) {
      Object.assign(nuevo, { wa_token_cifrado: null, wa_numero_id: null, wa_idioma: null }); cambios.push('whatsapp quitado');
    } else {
      const numeroId = limpio(w.numeroId, 40);
      if (!/^\d{5,30}$/.test(numeroId)) throw new ApiError(400, 'El identificador del número de WhatsApp son solo números (lo da Meta en «Número de teléfono»).');
      const idioma = limpio(w.idioma, 10);
      if (idioma && !/^[a-z]{2}(_[A-Z]{2})?$/.test(idioma)) throw new ApiError(400, 'Idioma de las plantillas inválido (por ejemplo: es o es_AR).');
      const token = limpio(w.token, 1000);
      if (token && !/^[A-Za-z0-9_\-.|]{20,1000}$/.test(token)) throw new ApiError(400, 'El token de WhatsApp no tiene un formato válido.');
      if (!token && !secretos.descifrar(previo.wa_token_cifrado)) throw new ApiError(400, 'Falta el token de WhatsApp.');
      Object.assign(nuevo, { wa_numero_id: numeroId, wa_idioma: idioma || null, ...(token ? { wa_token_cifrado: secretos.cifrar(token) } : {}) });
      cambios.push(token ? 'whatsapp (token nuevo)' : 'whatsapp');
    }
  }
  if (d.pagopar && typeof d.pagopar === 'object') {
    const p = d.pagopar;
    if (p.quitar === true) {
      Object.assign(nuevo, { pp_publica: null, pp_privada_cifrada: null }); cambios.push('pagopar quitado');
    } else {
      const publica = limpio(p.publica, 200);
      if (!/^[A-Za-z0-9]{8,200}$/.test(publica)) throw new ApiError(400, 'La clave pública de Pagopar no tiene un formato válido.');
      const privada = limpio(p.privada, 200);
      if (privada && !/^[A-Za-z0-9]{8,200}$/.test(privada)) throw new ApiError(400, 'La clave privada de Pagopar no tiene un formato válido.');
      if (!privada && !secretos.descifrar(previo.pp_privada_cifrada)) throw new ApiError(400, 'Falta la clave privada de Pagopar.');
      Object.assign(nuevo, { pp_publica: publica, ...(privada ? { pp_privada_cifrada: secretos.cifrar(privada) } : {}) });
      cambios.push(privada ? 'pagopar (clave privada nueva)' : 'pagopar');
    }
  }
  if (!cambios.length) throw new ApiError(400, 'No hay nada para cambiar');

  await query(`INSERT INTO clinica_integraciones (clinica_id, wa_token_cifrado, wa_numero_id, wa_idioma, pp_publica, pp_privada_cifrada, actualizado_en, actualizado_por)
      VALUES ($1,$2,$3,$4,$5,$6,now(),$7)
      ON CONFLICT (clinica_id) DO UPDATE SET wa_token_cifrado=$2, wa_numero_id=$3, wa_idioma=$4, pp_publica=$5, pp_privada_cifrada=$6, actualizado_en=now(), actualizado_por=$7`,
  [c.id, nuevo.wa_token_cifrado || null, nuevo.wa_numero_id || null, nuevo.wa_idioma || null, nuevo.pp_publica || null, nuevo.pp_privada_cifrada || null, actor.id]);
  await integraciones.refrescar(c.id);
  await auditoria.registrar({
    clinicaId: c.id, usuarioId: actor.id, usuarioNombre: `${actor.nombre} (DOVA)`, accion: 'integraciones_editadas', modulo: 'clinica', entidadId: c.id,
    detalle: { cambios }, // nunca los secretos
  });
  return obtener(c.id);
}

async function probarWhatsapp(id) {
  const c = await clinica(id);
  return whatsapp.probar(c.id);
}

module.exports = { obtener, guardarDatos, guardarLogo, quitarLogo, logo, guardarIntegraciones, probarWhatsapp };
