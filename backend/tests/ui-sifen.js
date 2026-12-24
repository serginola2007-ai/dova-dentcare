/* global window, document, DovaApp, DOVA */
// Factura electrónica en pantalla (con un SIFEN falso en :4710; el servidor arranca con
// SIFEN_URL_BASE=http://localhost:4710): Configuración → «Factura electrónica (SIFEN)»,
// carga del certificado, probar conexión, activar y el bloque SIFEN del detalle de la factura.
// Escritorio claro y celular oscuro, sin desbordes ni errores de consola.
const os = require('os'); const fs = require('fs'); const path = require('path'); const http = require('http');
const forge = require('node-forge');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { enVentana } = require('./ayuda-ventana');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const DIR = process.env.CAPTURAS || os.tmpdir(); const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const desborde = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

function p12(clave) {
  const k = forge.pki.rsa.generateKeyPair(2048); const c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = '02'; c.validity.notBefore = new Date(Date.now() - 86400000); c.validity.notAfter = new Date(Date.now() + 300 * 86400000);
  const a = [{ name: 'commonName', value: 'CLINICA UI SIFEN' }, { type: '2.5.4.5', value: 'RUC80012345-6' }]; c.setSubject(a); c.setIssuer(a); c.sign(k.privateKey, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], clave, { algorithm: '3des' })).getBytes(), 'binary');
}
const sobre = (x) => `<?xml version="1.0" encoding="UTF-8"?><env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope"><env:Body>${x}</env:Body></env:Envelope>`;
const sifen = http.createServer((rq, rs) => {
  let d = ''; rq.on('data', (c) => { d += c; });
  rq.on('end', () => {
    rs.setHeader('content-type', 'application/xml');
    if (rq.url.includes('recibe')) { const cdc = (d.match(/<DE Id="(\d{44})"/) || [])[1]; return rs.end(sobre(`<ns2:rRetEnviDe xmlns:ns2="x"><ns2:rProtDe><ns2:Id>${cdc}</ns2:Id><ns2:dEstRes>Aprobado</ns2:dEstRes><ns2:dProtAut>987654</ns2:dProtAut><ns2:gResProc><ns2:dCodRes>0260</ns2:dCodRes><ns2:dMsgRes>Autorización del DE satisfactoria</ns2:dMsgRes></ns2:gResProc></ns2:rProtDe></ns2:rRetEnviDe>`)); }
    if (rq.url.includes('consulta-ruc')) return rs.end(sobre('<ns2:rResEnviConsRUC xmlns:ns2="x"><ns2:dCodRes>0502</ns2:dCodRes><ns2:dMsgRes>RUC encontrado</ns2:dMsgRes><ns2:xContRUC><ns2:dRazCons>CLINICA UI</ns2:dRazCons><ns2:dRUCFactElec>S</ns2:dRUCFactElec></ns2:xContRUC></ns2:rResEnviConsRUC>'));
    if (rq.url.includes('consulta')) return rs.end(sobre('<ns2:rEnviConsDeResponse xmlns:ns2="x"><ns2:dCodRes>0422</ns2:dCodRes><ns2:dMsgRes>CDC encontrado</ns2:dMsgRes></ns2:rEnviConsDeResponse>'));
    rs.end(sobre('<x/>'));
  });
});

(async () => {
  await new Promise((r) => sifen.listen(4710, r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sifen-ui-')); const archivo = path.join(dir, 'clinica.p12');
  fs.writeFileSync(archivo, p12('clave-ui'));
  const antes = (await db.query('SELECT ruc, razon_social, timbrado, direccion FROM facturacion_config WHERE clinica_id=1')).rows[0];
  await db.query("UPDATE facturacion_config SET ruc='80012345-6', razon_social='Clínica UI S.A.', timbrado='12345678', timbrado_vence='2030-12-31', direccion='Av. España', modo_emision='timbrado', sifen_certificado=NULL, sifen_csc=NULL WHERE clinica_id=1");
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    for (const [ancho, alto, tema] of [[1366, 900, 'claro'], [390, 844, 'oscuro']]) {
      await db.query('DELETE FROM login_intentos');
      await db.query("UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido=$1 WHERE username='admin' AND clinica_id=1", [tema]);
      const ctx = await b.newContext({ viewport: { width: ancho, height: alto } }); const p = await ctx.newPage();
      const err = []; p.on('pageerror', (x) => err.push(x.message));
      p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|google|status of 4|Failed to load resource/.test(m.text())) err.push(m.text()); });
      await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(800); await enVentana(p);
      const tt = `${ancho}px ${tema}`;
      await p.evaluate(() => DovaApp.navegar('facturacion', 'config'));
      await p.waitForSelector('[data-sifen-form]', { timeout: 15000 }).catch(async (e) => { await p.screenshot({ path: `${DIR}/sifen-error.png` }); console.log(err); throw e; });
      P(`${tt}: Configuración muestra la sección de factura electrónica`, true);
      if (ancho > 800) {
        const f = '[data-sifen-form]';
        await p.selectOption(`${f} [name=tipoContribuyente]`, '2');
        await p.fill(`${f} [name=timbradoInicio]`, '2026-01-01');
        await p.fill(`${f} [name=actividadCodigo]`, '86202');
        await p.fill(`${f} [name=actividadDescripcion]`, 'Actividades de odontología');
        await p.selectOption(`${f} [name=departamento]`, '1');
        await p.selectOption(`${f} [name=distrito]`, '1');
        await p.selectOption(`${f} [name=ciudad]`, '1');
        await p.fill(`${f} [name=numeroCasa]`, '100');
        await p.fill(`${f} [name=idCsc]`, '1');
        await p.fill(`${f} [name=csc]`, 'ABCD0000000000000000000000000000');
        await p.click(`${f} button:has-text("Guardar datos")`); await p.waitForTimeout(1500);
        await p.setInputFiles('[data-sifen-cert] [name=certificado]', archivo);
        await p.fill('[data-sifen-cert] [name=clave]', 'clave-ui');
        await p.click('[data-sifen-cert] button'); await p.waitForTimeout(2500);
        P(`${tt}: el certificado queda cargado`, /CLINICA UI SIFEN/.test(await p.textContent('[data-sifen-cert]')), await p.textContent('[data-sifen-cert]'));
        await p.click('[data-sifen-probar]'); await p.waitForTimeout(1500);
        P(`${tt}: probar conexión avisa que anda`, /Conexión correcta/.test(await p.textContent('body')));
        await p.click('[data-sifen-activar="si"]');
        await p.locator('[data-si], button:has-text("Activar")').last().click(); await p.waitForTimeout(1500);
        P(`${tt}: queda activada`, (await db.query('SELECT modo_emision FROM facturacion_config WHERE clinica_id=1')).rows[0].modo_emision === 'electronico');
      } else {
        P(`${tt}: muestra que está activa`, /Activa/.test(await p.textContent('.dova-sifen-estado')));
      }
      await p.screenshot({ path: `${DIR}/sifen-config-${ancho}.png`, fullPage: false });
      P(`${tt}: sin desborde en la configuración`, !(await desborde(p)));
      // Factura electrónica y su bloque SIFEN
      const pac = (await db.query("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, activo) VALUES (1,'Ana',$1,$2,true) RETURNING id", [`Sifen UI ${ancho}`, String(3300000 + ancho + (Date.now() % 100000))])).rows[0].id;
      const r = await p.evaluate(async (pid) => (await DOVA.post('/facturacion', { pacienteId: pid, condicion: 'contado', metodoPago: 'efectivo', items: [{ descripcion: 'Consulta', cantidad: 1, precioUnitario: 120000, tasaIva: 10 }] })).id, pac);
      await p.evaluate((id) => DovaApp.navegar('facturacion', `factura/${id}`), r);
      await p.waitForSelector('.dova-sifen-bloque', { timeout: 15000 });
      const bl = await p.textContent('.dova-sifen-bloque');
      P(`${tt}: el detalle muestra «Aprobada» y el CDC`, /Aprobada por el SIFEN/.test(bl) && /\d{4} \d{4}/.test(bl), bl);
      await p.click('[data-nc]'); await p.waitForSelector('[name=motivoSifen]');
      await p.fill('[name=monto]', '20000'); await p.fill('[name=motivo]', 'Descuento de prueba'); await p.waitForTimeout(400);
      await p.locator('button:visible', { hasText: 'Emitir nota de crédito' }).last().click();
      await p.waitForSelector('[data-nc-pdf]', { timeout: 15000 });
      P(`${tt}: la nota de crédito electrónica queda aprobada con su PDF`, /Aprobada por el SIFEN/.test(await p.locator('section', { hasText: 'Notas de crédito' }).last().textContent()));
      await p.screenshot({ path: `${DIR}/sifen-factura-${ancho}.png` });
      P(`${tt}: sin desborde en el detalle`, !(await desborde(p)));
      P(`${tt}: sin errores de consola`, err.length === 0, err);
      await ctx.close();
    }
  } catch (e) { console.error(e); res.push(false); }
  await db.query("UPDATE facturacion_config SET modo_emision='timbrado', sifen_certificado=NULL, sifen_certificado_clave=NULL, sifen_csc=NULL, ruc=$1, razon_social=$2, timbrado=$3, direccion=$4 WHERE clinica_id=1", [antes.ruc, antes.razon_social, antes.timbrado, antes.direccion]);
  await db.query("UPDATE usuarios SET tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  await b.close(); await db.end(); sifen.close(); fs.rmSync(dir, { recursive: true, force: true });
  const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`);
  process.exit(ok === res.length ? 0 : 1);
})();
