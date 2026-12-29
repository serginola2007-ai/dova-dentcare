// Datos de demostración desde el panel de Plataforma.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 500)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const login = async (u, p, slug) => { await db.query('DELETE FROM login_intentos'); return req('POST', '/auth/login', { username: u, password: p, ...(slug ? { clinicaSlug: slug } : {}) }); };
const SLUG = `demo-${Date.now() % 100000000}`;

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
  try {
    const A = (await login('admin', 'admin')).j.accessToken;
    const R = (await login('recep1', 'clave123')).j.accessToken;
    const alta = await req('POST', '/plataforma/clinicas', { nombre: 'Clínica Demo de Prueba', slug: SLUG, plan: 'premium' }, A);
    P('alta de la clínica de demostración', alta.s === 200, alta);
    const id = alta.j.id;
    P('recepción no puede cargar la demo', (await req('POST', `/plataforma/clinicas/${id}/demo`, {}, R)).s === 403);
    P('sin sesión no puede cargar la demo', (await req('POST', `/plataforma/clinicas/${id}/demo`, {})).s === 401);
    P('clínica inexistente', (await req('POST', '/plataforma/clinicas/999999/demo', {}, A)).s === 404);
    const conPac = (await db.query('SELECT c.id FROM clinicas c WHERE NOT c.es_plataforma AND EXISTS (SELECT 1 FROM pacientes p WHERE p.clinica_id=c.id) ORDER BY c.id LIMIT 1')).rows[0];
    P('una clínica con pacientes no recibe la demo', conPac && (await req('POST', `/plataforma/clinicas/${conPac.id}/demo`, {}, A)).s === 409, conPac);
    P('la cuenta de DOVA no recibe la demo (no es una clínica)', (await req('POST', '/plataforma/clinicas/1/demo', {}, A)).s === 404);

    // Clínicas ficticias: la más chica (consultorio con 1 odontóloga).
    const fic = (await req('GET', '/plataforma/ficticias', undefined, A)).j;
    P('lista las clínicas ficticias', Array.isArray(fic) && fic.length >= 5, fic);
    const chica = fic.find((f) => f.odontologos === 1);
    const fc = await req('POST', `/plataforma/ficticias/${chica.indice}`, {}, A);
    P('crea (o ya tenía) la clínica ficticia', fc.s === 200 && (fc.j.creada || fc.j.yaExistia), fc.j);
    const filaF = (await req('GET', '/plataforma/clinicas', undefined, A)).j.find((c) => c.nombre === chica.nombre);
    P('figura en el panel como Ficticia y cuenta como cliente', filaF && filaF.ficticia && !filaF.demo && filaF.soporteHasta && filaF.mesesAtraso === 2, filaF);
    const datosF = (await db.query(`SELECT (SELECT count(*)::int FROM pacientes WHERE clinica_id=$1) AS pac, (SELECT count(*)::int FROM odontologos WHERE clinica_id=$1) AS od,
      (SELECT count(*)::int FROM turnos WHERE clinica_id=$1) AS tur, (SELECT count(*) FROM pacientes WHERE clinica_id=$1 AND telefono NOT LIKE '0900%')::int AS tel_reales`, [filaF.id])).rows[0];
    P('tiene pacientes, odontóloga y agenda, sin teléfonos reales', datosF.pac === chica.pacientes && datosF.od === 1 && datosF.tur > 50 && datosF.tel_reales === 0, datosF);
    P('no se crea dos veces', (await req('POST', `/plataforma/ficticias/${chica.indice}`, {}, A)).j.yaExistia === true);
    P('índice inexistente da 404', (await req('POST', '/plataforma/ficticias/99', {}, A)).s === 404);
    let fila = (await req('GET', '/plataforma/clinicas', undefined, A)).j.find((c) => c.id === id);
    P('la lista la marca vacía', fila && fila.vacia === true && fila.demo === false, fila);

    const t0 = Date.now();
    const d = await req('POST', `/plataforma/clinicas/${id}/demo`, {}, A);
    P('carga la demo', d.s === 200 && d.j.pacientes === 36 && d.j.turnos > 200 && d.j.pagos > 100 && d.j.presupuestos === 7 && d.j.insumos === 14, d.j);
    const orto = (await db.query("SELECT count(*)::int n, count(DISTINCT plan_pago_id)::int pl, (SELECT count(*)::int FROM orto_visitas WHERE clinica_id=$1) v FROM orto_casos WHERE clinica_id=$1", [id])).rows[0];
    P('trae casos de ortodoncia con cuotas y controles', d.j.ortodoncia === 7 && orto.n === 7 && orto.pl === 7 && orto.v > 30, orto);
    P('tarda menos de 60 segundos', Date.now() - t0 < 60000, Date.now() - t0);
    P('devuelve dos usuarios de prueba con clave', d.j.usuarios.length === 2 && d.j.usuarios.every((u) => /^Demo-/.test(u.clave)), d.j.usuarios);
    P('no se puede cargar dos veces', (await req('POST', `/plataforma/clinicas/${id}/demo`, {}, A)).s === 409);
    fila = (await req('GET', '/plataforma/clinicas', undefined, A)).j.find((c) => c.id === id);
    P('la lista la marca como demostración', fila.vacia === false && fila.demo === true, fila);

    const c = (await db.query('SELECT * FROM clinicas WHERE id=$1', [id])).rows[0];
    P('envíos automáticos apagados', !c.recordatorio_auto && !c.cobranza_auto && !c.controles_auto && !c.encuesta_auto && !c.resumen_activo && !c.indicaciones_auto && !c.lista_espera_auto, c);
    const tels = (await db.query("SELECT count(*)::int n FROM pacientes WHERE clinica_id=$1 AND telefono NOT LIKE '0900%'", [id])).rows[0].n;
    P('todos los teléfonos son de demostración (0900)', tels === 0, tels);
    const mails = (await db.query("SELECT count(*)::int n FROM pacientes WHERE clinica_id=$1 AND email IS NOT NULL AND email NOT LIKE '%.invalid'", [id])).rows[0].n;
    P('todos los correos son .invalid', mails === 0, mails);

    const rec = d.j.usuarios.find((u) => u.usuario === 'recepcion');
    const L = await login('recepcion', rec.clave, SLUG);
    P('la recepción de la demo entra', L.s === 200 && L.j.accessToken, L);
    const T = L.j.accessToken;
    const pac = await req('GET', '/pacientes?limit=100', undefined, T);
    const lista = Array.isArray(pac.j) ? pac.j : (pac.j && (pac.j.data || pac.j.items || pac.j.pacientes)) || [];
    P('ve los pacientes de la demo', pac.s === 200 && lista.length >= 20, pac.s);
    const deOtra = (await db.query('SELECT count(*)::int n FROM pacientes WHERE clinica_id=1')).rows[0].n;
    P('la clínica 1 no recibió nada', deOtra > 0 && !lista.some((p) => p.clinica_id === 1));
    const hoy = new Date().toISOString().slice(0, 10);
    const hasta = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
    const ag = await req('GET', `/agenda?desde=${hoy}&hasta=${hasta}`, undefined, T);
    const turnos = Array.isArray(ag.j) ? ag.j : (ag.j && ag.j.data) || [];
    P('agenda con turnos próximos', ag.s === 200 && turnos.length > 10, ag.s);

    const atenc = (await db.query("SELECT count(*)::int n FROM ajustes_cuenta WHERE clinica_id=$1 AND tipo='atencion'", [id])).rows[0].n;
    const atend = (await db.query("SELECT count(*)::int n FROM turnos WHERE clinica_id=$1 AND estado='atendido'", [id])).rows[0].n;
    P('cada turno atendido tiene su cargo', atenc === atend && atend > 100, { atenc, atend });
    const vencidas = (await db.query(`SELECT count(*)::int n FROM cuotas c JOIN planes_pago p ON p.id=c.plan_pago_id
      WHERE p.clinica_id=$1 AND c.estado<>'pagada' AND c.vencimiento < CURRENT_DATE`, [id])).rows[0].n;
    P('hay una cuota vencida para mostrar avisos de cobro', vencidas >= 1, vencidas);
    const bajo = (await db.query('SELECT count(*)::int n FROM insumos WHERE clinica_id=$1 AND stock_actual < stock_minimo', [id])).rows[0].n;
    P('hay insumos bajo el mínimo', bajo >= 2, bajo);
    const caja = (await db.query("SELECT count(*)::int n FROM caja_aperturas WHERE clinica_id=$1 AND estado='abierta'", [id])).rows[0].n;
    P('la caja de hoy quedó abierta', caja === 1, caja);

    // Candados de envío
    const demo = require('../src/modules/plataforma/demo');
    P('0900 se reconoce como demostración', demo.esTelefonoDemo('0900 201 100') && demo.esTelefonoDemo('595900201100') && demo.esTelefonoDemo('+595 900 201 100'));
    P('un celular real no es de demostración', !demo.esTelefonoDemo('0981 123 456') && !demo.esTelefonoDemo('595981123456'));
    process.env.WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || 't'; process.env.WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '1';
    let errWa = null; try { await require('../src/utils/whatsapp').enviarPlantilla('595900201100', ['x']); } catch (e) { errWa = e.message; }
    P('WhatsApp se niega a mandar a un número de demostración', /demostración/.test(errWa || ''), errWa);
    process.env.MAIL_TRANSPORTE = process.env.MAIL_TRANSPORTE || 'archivo'; process.env.MAIL_ARCHIVO = process.env.MAIL_ARCHIVO || '/tmp/dova-mails-demo.jsonl';
    let errMail = null; try { await require('../src/utils/correo').enviar({ para: 'ana@demo.dova.invalid', asunto: 'x', texto: 'x' }); } catch (e) { errMail = e.message; }
    P('el correo se niega a mandar a .invalid', /demostración/.test(errMail || ''), errMail);
  } catch (e) { P('sin errores', false, e.stack); }
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} pruebas OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
