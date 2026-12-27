// Teléfonos como se escriben de verdad: el número de WhatsApp sale bien o no sale. Sin servidor ni base.
//   node tests/telefonos.test.js
const fs = require('fs'); const path = require('path');
const { normalizarTelefonoPy } = require('../src/utils/mensajes');
const front = fs.readFileSync(path.join(__dirname, '../../frontend/app/components/ayudantes.js'), 'utf8');
const cuerpo = (t, n) => { const i = t.indexOf(`function ${n}(tel) {`); const j = t.indexOf('|| null;', i); return t.slice(t.indexOf('{', i), j).replace(/\s+/g, ' '); };
const back = fs.readFileSync(path.join(__dirname, '../src/utils/mensajes.js'), 'utf8');
const CASOS = {
  '0981 123 456': '595981123456', '+595 981 123456': '595981123456', '595981123456': '595981123456', '981123456': '595981123456', '0981-123-456': '595981123456', '(0981) 123.456': '595981123456',
  '0981 123 456 / 0971 222 333': '595981123456', '0981123456 y 0971222333': '595981123456', '0981123456, 0971222333': '595981123456', '0981123456 0971222333': '595981123456', '0981 123 456 - 0971 222 333': '595981123456',
  '021 555 123 / 0981 123 456': '595981123456', '021 555 123': '59521555123', '(021) 555-123 int. 4': '59521555123', '0981 123 456 (mamá)': '595981123456',
  '+595 0981 123 456': '595981123456', '00595 981 123 456': '595981123456', '+54 9 11 2345 6789': '5491123456789', '+55 45 99999 1234': '5545999991234',
  '0981 12345': null, '0981 123 4567': null, '123': null, 'no tiene': null, '': null,
};
let mal = 0; const P = (n, ok, d) => { if (!ok) mal += 1; console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : JSON.stringify(d)); };
for (const [t, esperado] of Object.entries(CASOS)) P(`«${t}» → ${esperado}`, normalizarTelefonoPy(t) === esperado, normalizarTelefonoPy(t));
P('sin teléfono', normalizarTelefonoPy(null) === null && normalizarTelefonoPy(undefined) === null);
P('la pantalla y el servidor hacen la misma cuenta', cuerpo(back, 'normalizarTelefonoPy') === cuerpo(front, 'telWhatsapp') && cuerpo(front, 'telWhatsapp').length > 200, [cuerpo(back, 'normalizarTelefonoPy'), cuerpo(front, 'telWhatsapp')]);
const sueltos = [];
(function mirar(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const r = path.join(d, f.name); if (f.isDirectory()) mirar(r); else if (f.name.endsWith('.js') && /'595'|`595\$/.test(fs.readFileSync(r, 'utf8')) && f.name !== 'ayudantes.js') sueltos.push(f.name); } })(path.join(__dirname, '../../frontend/app'));
P('ninguna pantalla arma el número por su cuenta', sueltos.length === 0, sueltos);
console.log(`\n${mal ? `${mal} con error` : 'Todo bien'}`); process.exit(mal ? 1 : 0);
