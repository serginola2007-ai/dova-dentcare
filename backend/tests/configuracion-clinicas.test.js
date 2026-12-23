// Configuración de cada clínica desde el panel del dueño de DOVA: datos, logo e integraciones propias
// (WhatsApp Business y Pagopar, con los secretos cifrados). Requiere DATABASE_URL (dova_sim) y DOVA_URL.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const login = async (u, p) => { await db.query('DELETE FROM login_intentos'); return req('POST', '/auth/login', { username: u, password: p }); };
// PNG de 1x1 válido.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

(async () => {
  let cid; let nombreOriginal;
  try {
    await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
    const A = (await login('admin', 'admin')).j.accessToken;
    const R = (await login('recep1', 'clave123')).j.accessToken;
    const c = (await db.query('SELECT id, nombre FROM clinicas WHERE NOT es_plataforma AND activa ORDER BY id LIMIT 1')).rows[0];
    cid = c.id; nombreOriginal = c.nombre;

    // Permisos y alcance
    P('sin ser el dueño de DOVA no se puede ver', (await req('GET', `/plataforma/clinicas/${cid}/configuracion`, undefined, R)).s === 403);
    P('la cuenta de DOVA no se configura desde acá (404)', (await req('GET', '/plataforma/clinicas/1/configuracion', undefined, A)).s === 404);
    const g = await req('GET', `/plataforma/clinicas/${cid}/configuracion`, undefined, A);
    P('trae datos, logo e integraciones', g.s === 200 && g.j.datos.nombre === nombreOriginal && 'whatsapp' in g.j && 'pagopar' in g.j, g.j);

    // Datos
    const d = await req('PUT', `/plataforma/clinicas/${cid}/configuracion/datos`, { nombre: 'Clínica Cambiada Prueba', color_primario: '#123456', telefono: '0900 999 111', horario_atencion: 'Lunes a viernes' }, A);
    P('guarda nombre, color, teléfono y horario', d.s === 200 && d.j.datos.nombre === 'Clínica Cambiada Prueba' && d.j.datos.color_primario === '#123456', d.j);
    P('el nombre nuevo se ve en el panel', (await req('GET', '/plataforma/clinicas', undefined, A)).j.some((x) => x.id === cid && x.nombre === 'Clínica Cambiada Prueba'));
    P('color inválido da 400', (await req('PUT', `/plataforma/clinicas/${cid}/configuracion/datos`, { color_primario: 'rojo' }, A)).s === 400);
    P('nombre vacío da 400', (await req('PUT', `/plataforma/clinicas/${cid}/configuracion/datos`, { nombre: '' }, A)).s === 400);
    const aud = (await db.query("SELECT usuario_nombre FROM auditoria WHERE clinica_id=$1 AND modulo='clinica' AND accion='editar' ORDER BY id DESC LIMIT 1", [cid])).rows[0];
    P('queda en la auditoría de la clínica como DOVA', aud && /\(DOVA\)/.test(aud.usuario_nombre), aud);

    // Logo
    const fd = new FormData(); fd.append('logo', new Blob([PNG], { type: 'image/png' }), 'logo.png');
    const up = await fetch(`${B}/plataforma/clinicas/${cid}/configuracion/logo`, { method: 'POST', headers: { authorization: `Bearer ${A}` }, body: fd });
    const upj = await up.json().catch(() => null);
    P('sube el logo', up.status === 200 && upj.tieneLogo === true, upj);
    const lg = await fetch(`${B}/plataforma/clinicas/${cid}/configuracion/logo`, { headers: { authorization: `Bearer ${A}` } });
    P('devuelve el logo', lg.status === 200 && /image\/png/.test(lg.headers.get('content-type')));
    const malo = new FormData(); malo.append('logo', new Blob([Buffer.from('<svg></svg>')], { type: 'image/png' }), 'x.png');
    P('rechaza algo que no es PNG/JPG', (await fetch(`${B}/plataforma/clinicas/${cid}/configuracion/logo`, { method: 'POST', headers: { authorization: `Bearer ${A}` }, body: malo })).status === 400);
    P('quita el logo', (await req('DELETE', `/plataforma/clinicas/${cid}/configuracion/logo`, undefined, A)).j.tieneLogo === false);

    // Integraciones
    const TOKEN = 'EAAGprueba1234567890tokenSecretoXYZ9';
    P('número inválido da 400', (await req('PUT', `/plataforma/clinicas/${cid}/configuracion/integraciones`, { whatsapp: { numeroId: 'abc', token: TOKEN } }, A)).s === 400);
    P('sin token la primera vez da 400', (await req('PUT', `/plataforma/clinicas/${cid}/configuracion/integraciones`, { whatsapp: { numeroId: '1098765432109' } }, A)).s === 400);
    const w = await req('PUT', `/plataforma/clinicas/${cid}/configuracion/integraciones`, { whatsapp: { numeroId: '1098765432109', idioma: 'es', token: TOKEN } }, A);
    P('guarda WhatsApp propio y no devuelve el token', w.s === 200 && w.j.whatsapp.propia && w.j.whatsapp.token.endsWith('XYZ9') && !JSON.stringify(w.j).includes(TOKEN), w.j);
    const fila = (await db.query('SELECT wa_token_cifrado FROM clinica_integraciones WHERE clinica_id=$1', [cid])).rows[0];
    P('en la base el token está cifrado', fila && fila.wa_token_cifrado.startsWith('v1:') && !fila.wa_token_cifrado.includes(TOKEN));
    const w2 = await req('PUT', `/plataforma/clinicas/${cid}/configuracion/integraciones`, { whatsapp: { numeroId: '1098765432100', idioma: 'es' } }, A);
    P('cambiar el número sin token conserva el token', w2.s === 200 && w2.j.whatsapp.propia && w2.j.whatsapp.numeroId === '1098765432100' && w2.j.whatsapp.token.endsWith('XYZ9'), w2.j);
    const auI = (await db.query("SELECT detalle::text AS d FROM auditoria WHERE clinica_id=$1 AND accion='integraciones_editadas' ORDER BY id DESC LIMIT 1", [cid])).rows[0];
    P('la auditoría no guarda el token', auI && !auI.d.includes(TOKEN), auI);

    // La clínica usa su WhatsApp: se ve conectado adentro (entrando como soporte con su permiso).
    await db.query("UPDATE clinicas SET soporte_hasta = now() + interval '1 hour' WHERE id=$1", [cid]);
    const ent = await req('POST', `/soporte/ingresar/${cid}`, {}, A);
    const rc = await req('GET', '/recordatorios/config', undefined, A);
    P('adentro de la clínica, WhatsApp figura conectado', ent.s === 200 && rc.s === 200 && rc.j.whatsappConectado === true, { ent: ent.s, rc: rc.j });
    await req('POST', '/soporte/salir', {}, A);

    const pp = await req('PUT', `/plataforma/clinicas/${cid}/configuracion/integraciones`, { pagopar: { publica: 'pub1234567890abcd', privada: 'priv1234567890abcd' } }, A);
    P('guarda Pagopar propio (privada cifrada y oculta)', pp.s === 200 && pp.j.pagopar.propia && !JSON.stringify(pp.j).includes('priv1234567890abcd'), pp.j);
    P('clave pública inválida da 400', (await req('PUT', `/plataforma/clinicas/${cid}/configuracion/integraciones`, { pagopar: { publica: 'x y', privada: 'priv1234567890abcd' } }, A)).s === 400);
    const q = await req('PUT', `/plataforma/clinicas/${cid}/configuracion/integraciones`, { whatsapp: { quitar: true }, pagopar: { quitar: true } }, A);
    P('quitar vuelve a las del servidor', q.s === 200 && !q.j.whatsapp.propia && !q.j.pagopar.propia, q.j);
    P('sin ser el dueño no se pueden cambiar', (await req('PUT', `/plataforma/clinicas/${cid}/configuracion/integraciones`, { whatsapp: { quitar: true } }, R)).s === 403);
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    if (cid) {
      await db.query('UPDATE clinicas SET nombre=$2, soporte_hasta=NULL WHERE id=$1', [cid, nombreOriginal]).catch(() => {});
      await db.query('UPDATE sesiones SET soporte_clinica_id=NULL WHERE soporte_clinica_id IS NOT NULL').catch(() => {});
    }
    await db.end();
    console.log(`\n${res.filter(Boolean).length}/${res.length}`);
    process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
