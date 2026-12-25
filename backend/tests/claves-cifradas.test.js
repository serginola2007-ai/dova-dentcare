// Claves propias de cada clínica (WhatsApp, Pagopar, SIFEN) cuando cambia la clave de cifrado del servidor.
// Lo central: una clínica con claves ilegibles NUNCA usa las del servidor (los pagos irían a otra cuenta).
// Requiere DATABASE_URL. No necesita el servidor prendido.
const crypto = require('crypto');
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
process.env.JWT_SECRET = 'clave-uno-de-prueba-0123456789'; delete process.env.DOVA_CLAVE_SECRETOS;
Object.assign(process.env, { WHATSAPP_TOKEN: 'token-servidor', WHATSAPP_PHONE_NUMBER_ID: '111', PAGOPAR_PUBLIC_KEY: 'pub-servidor', PAGOPAR_PRIVATE_KEY: 'priv-servidor' });
const { query, pool } = require('../src/config/db');
const secretos = require('../src/utils/secretos'); const integ = require('../src/utils/integraciones');
const wa = require('../src/utils/whatsapp'); const pago = require('../src/modules/cobro-online/proveedores/pagopar');
const sifen = require('../src/modules/sifen/sifen.service');

(async () => {
  const cs = (await query('SELECT c.id, c.nombre FROM clinicas c JOIN facturacion_config f ON f.clinica_id=c.id WHERE NOT c.es_plataforma ORDER BY c.id LIMIT 2')).rows; const [c, otra] = cs;
  const previa = (await query('SELECT * FROM clinica_integraciones WHERE clinica_id=$1', [c.id])).rows[0];
  const fp = (await query('SELECT sifen_certificado, sifen_certificado_clave, sifen_csc, sifen_id_csc FROM facturacion_config WHERE clinica_id=$1', [c.id])).rows[0];
  try {
    P('antes de cargar las claves, ninguna clínica usa las del servidor', !wa.configurado(c.id) && !pago.configurado(c.id));
    await query(`INSERT INTO clinica_integraciones (clinica_id, wa_token_cifrado, wa_numero_id, pp_publica, pp_privada_cifrada) VALUES ($1,$2,'222','pub-propia',$3)
      ON CONFLICT (clinica_id) DO UPDATE SET wa_token_cifrado=$2, wa_numero_id='222', pp_publica='pub-propia', pp_privada_cifrada=$3`, [c.id, secretos.cifrar('token-propio'), secretos.cifrar('priv-propia')]);
    await integ.cargar();
    P('con la misma clave, usa las propias', integ.de(c.id).wa.token === 'token-propio' && integ.de(c.id).pp.privada === 'priv-propia');
    P('una clínica sin claves propias usa las del servidor', !otra || (wa.configurado(otra.id) && pago.configurado(otra.id)));

    process.env.DOVA_CLAVE_SECRETOS = crypto.randomBytes(32).toString('base64'); await integ.cargar();
    P('agregar DOVA_CLAVE_SECRETOS después no pierde lo guardado', integ.de(c.id).pp.privada === 'priv-propia');
    const nuevo = secretos.cifrar('x'); process.env.JWT_SECRET = 'clave-dos-de-prueba-0123456789';
    P('con DOVA_CLAVE_SECRETOS, cambiar JWT_SECRET no afecta a lo nuevo', secretos.descifrar(nuevo) === 'x');

    await integ.cargar();
    P('claves ilegibles: Pagopar queda sin conectar, no pasa a la del servidor', !pago.configurado(c.id), integ.de(c.id));
    P('claves ilegibles: WhatsApp queda sin conectar, no pasa al del servidor', !wa.configurado(c.id), integ.de(c.id));
    P('el resto de las clínicas sigue igual', !otra || pago.configurado(otra.id));

    await query("UPDATE facturacion_config SET sifen_certificado='v1:AAAA:AAAA:AAAA', sifen_certificado_clave='v1:AAAA:AAAA:AAAA', sifen_csc='v1:AAAA:AAAA:AAAA', sifen_id_csc='0001' WHERE clinica_id=$1", [c.id]);
    const e = await sifen.estado(c.id);
    P('SIFEN pide volver a cargar el certificado y el CSC', !e.listo && e.faltantes.filter((x) => /volver a cargarlo/.test(x)).length === 2, e.faltantes);
    const est = await require('../src/utils/monitoreo').estado();
    const f = est.clavesIlegibles.find((x) => x.clinica === c.nombre);
    P('Estado del sistema dice qué clínica y qué claves', f && f.que.join() === 'WhatsApp,Pagopar,Factura electrónica', est.clavesIlegibles);
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    await query('DELETE FROM clinica_integraciones WHERE clinica_id=$1', [c.id]);
    if (previa) { const k = Object.keys(previa); await query(`INSERT INTO clinica_integraciones (${k.join(',')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(previa)); }
    if (fp) await query('UPDATE facturacion_config SET sifen_certificado=$2, sifen_certificado_clave=$3, sifen_csc=$4, sifen_id_csc=$5 WHERE clinica_id=$1', [c.id, fp.sifen_certificado, fp.sifen_certificado_clave, fp.sifen_csc, fp.sifen_id_csc]);
    await pool.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
