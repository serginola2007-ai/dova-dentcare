/* Un solo diseño para todo lo que DOVA imprime (recibo, presupuesto, plan, receta, consentimiento, historia, estado de cuenta, derivación):
   hoja A4, logo y datos de la clínica, recuadro con el tipo y número de documento, bloque del paciente, tablas que cortan bien de una
   hoja a otra (repiten el encabezado) y pie con número de página. La factura tiene el suyo (facturacion.pdf.js), con el mismo aspecto.
     const d = await documento.crear(res, { clinicaId, archivo, tipo, numero, lineas: ['Fecha: …'], corto })
     d.paciente(p) · d.seccion('…') · d.campo('Pieza', x) · d.texto('…') · d.tabla(columnas, filas) · d.totales([…]) · d.firmas([…]) · d.fin()
   Regla: ningún código interno ni fecha al revés; para estados usar estado(). La comprueba tests/documentos.test.js. */
const PDFDocument = require('pdfkit');
const { query } = require('../config/db');

const C = { tinta: '#242627', gris: '#5D6163', linea: '#D4D8DA', suave: '#F1F2F2', cebra: '#F6F7F8', alerta: '#B8443A', bien: '#3E7C62' };
const M = 40; const PIE = 58; const ARRIBA = 62;
const TZ = () => process.env.DOVA_TZ || 'America/Asuncion';
const gs = (n) => `Gs. ${Math.round(Number(n) || 0).toLocaleString('es-PY')}`;
const num = (n) => (Number(n) || 0).toLocaleString('es-PY', { maximumFractionDigits: 2 });
// Una fecha sin hora sale tal cual; un momento guardado, en el día de Paraguay.
const dia = (f) => { if (!f) return '-'; if (f instanceof Date) f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ() }).format(f); const m = String(f).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(f); };
const momento = (f) => (f ? `${dia(new Date(f))} a las ${new Date(f).toLocaleTimeString('es-PY', { timeZone: TZ(), hour: '2-digit', minute: '2-digit', hour12: false })}` : '-');
const NOMBRES = { en_proceso: 'En curso', en_progreso: 'En curso', completado: 'Terminado', finalizado: 'Terminado', oclusal_incisal: 'oclusal o incisal', lingual_palatina: 'lingual o palatina', no_erupcionado: 'sin erupcionar', extraccion_indicada: 'extracción indicada', restauracion: 'restauración', protesis: 'prótesis', a_reemplazar: 'a reemplazar' };
const estado = (e) => { if (!e) return '-'; const t = NOMBRES[e] || String(e).replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const edad = (f) => { if (!f) return null; const [a, m, d] = String(f instanceof Date ? f.toISOString() : f).slice(0, 10).split('-').map(Number); const [ha, hm, hd] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ() }).format(new Date()).split('-').map(Number); const e = ha - a - (hm < m || (hm === m && hd < d) ? 1 : 0); return e >= 0 ? e : null; };
// El color de la clínica solo si se lee bien sobre blanco; si no, el verde de DOVA.
function acento(c) { const m = /^#([0-9a-f]{6})$/i.exec(c || ''); if (!m) return C.bien; const [r, g, b] = [0, 2, 4].map((i) => { const v = parseInt(m[1].slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5 ? c : C.bien; }

async function crear(res, { clinicaId, archivo, tipo, numero = null, lineas = [], corto = null, leyenda = null, sello = null, sedeId = null }) {
  const [cl, fc, lugar] = await Promise.all([
    query('SELECT nombre, direccion, telefono, email, color_primario FROM clinicas WHERE id=$1', [clinicaId]).then((r) => r.rows[0] || {}),
    query('SELECT logo, ruc, razon_social FROM facturacion_config WHERE clinica_id=$1', [clinicaId]).then((r) => r.rows[0] || {}),
    sedeId ? query('SELECT dova_lugar($1) AS l', [sedeId]).then((r) => r.rows[0].l) : null]);
  const doc = new PDFDocument({ size: 'A4', autoFirstPage: false, bufferPages: true, margins: { top: ARRIBA, bottom: PIE, left: M, right: M }, info: { Title: [tipo, numero && `N.º ${numero}`].filter(Boolean).join(' '), Author: cl.nombre || 'DOVA', Creator: 'DOVA' } });
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${String(archivo).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-')}.pdf"`); res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res); doc.addPage(); const W = doc.page.width; const H = doc.page.height; const ancho = W - M * 2; const AC = acento(cl.color_primario);
  const f = (n, t, c = C.tinta) => doc.font(n ? 'Helvetica-Bold' : 'Helvetica').fontSize(t).fillColor(c);
  // Encabezado de la primera hoja
  let x = M; if (fc.logo) { try { doc.image(fc.logo, M, M, { fit: [78, 58] }); x = M + 90; } catch (_e) { /* logo ilegible: sale sin él */ } }
  const bw = 176; const bx = W - M - bw; const izq = bx - x - 14; f(1, 15).text(cl.nombre || 'Consultorio', x, M, { width: izq }); f(0, 8.5, C.gris);
  for (const l of [fc.razon_social && fc.razon_social !== cl.nombre ? fc.razon_social : null, fc.ruc ? `RUC: ${fc.ruc}` : null, lugar ? `Sucursal ${lugar}` : cl.direccion, [cl.telefono, cl.email].filter(Boolean).join(' · ')].filter(Boolean)) doc.text(l, { width: izq });
  const yIzq = Math.max(doc.y, fc.logo ? M + 58 : 0); f(1, 11); const hTipo = doc.heightOfString(tipo, { width: bw - 16, align: 'center' }); const hCaja = 18 + hTipo + (numero ? 17 : 0) + lineas.length * 12;
  doc.roundedRect(bx, M, bw, hCaja, 6).lineWidth(1).strokeColor(AC).stroke(); f(1, 11, AC).text(tipo, bx + 8, M + 9, { width: bw - 16, align: 'center' });
  if (numero) f(1, 12).text(`N.º ${numero}`, bx + 8, M + 12 + hTipo, { width: bw - 16, align: 'center' }); lineas.forEach((l, i) => f(0, 9).text(l, bx + 8, M + 12 + hTipo + (numero ? 18 : 0) + i * 12, { width: bw - 16, align: 'center' }));
  doc.x = M; doc.y = Math.max(yIzq, M + hCaja) + 14;

  const libre = () => H - PIE - doc.y; const cabe = (alto) => { if (libre() < alto) { doc.addPage(); doc.x = M; doc.y = ARRIBA; } };
  const d = {
    doc, ancho, gs, dia, cabe,
    // Datos del paciente en un recuadro: nombre arriba y, abajo, los datos en dos columnas.
    paciente(p, extra = [], rotulo = 'PACIENTE') {
      const e = edad(p.fecha_nacimiento); const l = [p.ci && `C.I.: ${p.ci}`, e !== null && `Edad: ${e} ${e === 1 ? 'año' : 'años'}`, p.telefono && `Teléfono: ${p.telefono}`, ...extra].filter(Boolean); const fil = Math.ceil(l.length / 2);
      const alto = 38 + fil * 13; const y = doc.y; doc.roundedRect(M, y, ancho, alto, 6).fillColor(C.suave).fill(); f(1, 7.5, C.gris).text(rotulo, M + 12, y + 8); f(1, 11.5).text(`${p.nombre} ${p.apellido}`, M + 12, y + 18, { width: ancho - 24, height: 14, ellipsis: true });
      l.forEach((t, i) => f(0, 9).text(t, M + 12 + (i % 2) * (ancho / 2), y + 34 + Math.floor(i / 2) * 13, { width: ancho / 2 - 20, height: 12, ellipsis: true })); doc.x = M; doc.y = y + alto + 12; return d;
    },
    seccion(t) { cabe(48); doc.moveDown(0.5); f(1, 10.5, AC).text(t, M, doc.y, { width: ancho }); doc.moveTo(M, doc.y + 2).lineTo(M + ancho, doc.y + 2).lineWidth(0.5).strokeColor(C.linea).stroke(); doc.y += 7; return d; },
    texto(t, { chico, color, fuerte, alinear, derecha } = {}) { f(fuerte, chico ? 8.5 : 9.5, color || C.tinta).text(String(t), M, doc.y, { width: ancho, align: derecha ? 'right' : alinear || 'left', lineGap: 1.5 }); doc.moveDown(0.25); return d; },
    campo(t, v) { if (v === null || v === undefined || String(v).trim() === '') return d; cabe(14); f(1, 9, C.gris).text(`${t}: `, M, doc.y, { width: ancho, continued: true, lineGap: 1.5 }); f(0, 9.5).text(String(v)); return d; },
    // columnas: [{ t, w (peso), a }]; filas: [{ v: [...], apagada, color, nota }]
    tabla(cols, filas, { vacio = 'Sin datos.' } = {}) {
      const peso = cols.reduce((a, c) => a + c.w, 0); const w = cols.map((c) => (c.w / peso) * ancho); if (!filas.length) return d.texto(vacio, { color: C.gris });
      const cab = () => { const y = doc.y; doc.rect(M, y, ancho, 18).fillColor(C.tinta).fill(); let cx = M; cols.forEach((c, i) => { f(1, 8, '#FFFFFF').text(c.t, cx + 5, y + 5.5, { width: w[i] - 10, align: c.a || 'left', lineBreak: false }); cx += w[i]; }); doc.y = y + 18; };
      cabe(18 + 34); cab();
      filas.forEach((r, n) => {
        f(0, 9); const hs = r.v.map((v, i) => doc.heightOfString(String(v ?? '-'), { width: w[i] - 10 })); const hv = Math.max(...hs); f(0, 8); const hn = r.nota ? doc.heightOfString(r.nota, { width: w[0] + w[1] - 10 }) + 2 : 0; const alto = Math.min(hv + hn + 8, H - ARRIBA - PIE - 30);
        if (libre() < alto) { doc.addPage(); doc.y = ARRIBA; cab(); } const y = doc.y; if (n % 2) doc.rect(M, y, ancho, alto).fillColor(C.cebra).fill(); let cx = M;
        r.v.forEach((v, i) => { f(r.fuerte, 9, r.color || (r.apagada ? C.gris : C.tinta)).text(String(v ?? '-'), cx + 5, y + 4, { width: w[i] - 10, align: cols[i].a || 'left', height: alto - 6, ellipsis: true }); cx += w[i]; }); if (r.nota) f(0, 8, C.gris).text(r.nota, M + 5, y + 5 + hs[0], { width: w[0] + w[1] - 10, height: hn, ellipsis: true });
        doc.moveTo(M, y + alto).lineTo(M + ancho, y + alto).lineWidth(0.5).strokeColor(C.linea).stroke(); doc.y = y + alto; });
      doc.x = M; doc.y += 8; return d;
    },
    // [[texto, valor, fuerte?]] alineado a la derecha; el importe nunca se parte en dos renglones.
    totales(l) { cabe(l.length * 16 + 10); const tw = 240; const tx = M + ancho - tw; for (const [t, v, fuerte] of l) { const y = doc.y + (fuerte ? 3 : 0); if (fuerte) { doc.moveTo(tx, y).lineTo(tx + tw, y).lineWidth(1).strokeColor(AC).stroke(); } const g = fuerte ? 12 : 9; f(fuerte, g, fuerte ? C.tinta : C.gris).text(t, tx, y + 4, { width: tw * 0.45, lineBreak: false }); f(fuerte, g).text(v, tx + tw * 0.4, y + 4, { width: tw * 0.6, align: 'right', lineBreak: false }); doc.y = y + (fuerte ? 20 : 14); } doc.x = M; doc.y += 6; return d; },
    recuadro(l) { const alto = 16 + l.length * 15; cabe(alto + 8); const y = doc.y; doc.roundedRect(M, y, ancho, alto, 6).lineWidth(0.8).strokeColor(C.linea).stroke(); l.forEach(([t, v, color, fuerte], i) => { const yy = y + 9 + i * 15; f(0, 9.5, C.gris).text(t, M + 12, yy, { width: ancho / 2, lineBreak: false }); f(fuerte, fuerte ? 11 : 9.5, color || C.tinta).text(v, M + ancho / 2, yy - (fuerte ? 1 : 0), { width: ancho / 2 - 12, align: 'right', lineBreak: false }); }); doc.x = M; doc.y = y + alto + 10; return d; },
    // Hasta dos firmas: [{ nombre, sub: [..], imagen }]. abajo: las lleva cerca del final de la hoja.
    firmas(l, { abajo = false } = {}) {
      const conImagen = l.some((s) => s.imagen); const alto = (conImagen ? 74 : 44) + 40; cabe(alto); let y = doc.y + (conImagen ? 74 : 44); if (abajo) y = Math.max(y, H - PIE - 90); const fw = 210; const xs = l.length > 1 ? [M, M + ancho - fw] : [M + ancho - fw];
      l.forEach((s, i) => { if (s.imagen) { try { doc.image(s.imagen, xs[i] + 5, y - 72, { fit: [fw - 10, 68], align: 'center', valign: 'bottom' }); } catch (_e) { /* imagen ilegible */ } } doc.moveTo(xs[i], y).lineTo(xs[i] + fw, y).lineWidth(0.8).strokeColor(C.gris).stroke(); f(0, 9.5).text(s.nombre, xs[i], y + 5, { width: fw, align: 'center' }); for (const t of (s.sub || []).filter(Boolean)) f(0, 8, C.gris).text(t, xs[i], doc.y, { width: fw, align: 'center' }); });
      doc.x = M; doc.y = y + 40; return d;
    },
    fin() {
      const r = doc.bufferedPageRange(); const pie = `Generado con DOVA el ${momento(new Date())}`;
      for (let i = r.start; i < r.start + r.count; i += 1) {
        doc.switchToPage(i); doc.page.margins.bottom = 0; doc.page.margins.top = 0; // sin esto, escribir en el margen agrega hojas en blanco
        if (sello) { doc.save().rotate(-30, { origin: [W / 2, H / 2] }); doc.fillOpacity(0.13); f(1, 84, C.alerta); doc.fillOpacity(0.13).text(sello, 0, H / 2 - 45, { width: W, align: 'center', lineBreak: false }); doc.restore(); doc.fillOpacity(1); }
        if (i > r.start) { f(1, 8.5, C.gris).text(cl.nombre || '', M, 34, { width: ancho / 2, height: 11, ellipsis: true }); f(0, 8.5, C.gris).text([tipo, numero && `N.º ${numero}`, corto].filter(Boolean).join(' · '), M + ancho / 2 - 60, 34, { width: ancho / 2 + 60, align: 'right', height: 11, ellipsis: true }); doc.moveTo(M, 49).lineTo(M + ancho, 49).lineWidth(0.5).strokeColor(C.linea).stroke(); }
        const y = H - 44; doc.moveTo(M, y).lineTo(M + ancho, y).lineWidth(0.5).strokeColor(C.linea).stroke(); if (leyenda) f(0, 7.5, C.gris).text(leyenda, M, y + 5, { width: ancho, align: 'center', height: 9, ellipsis: true });
        f(0, 7, C.gris).text(`${pie}  ·  Página ${i - r.start + 1} de ${r.count}`, M, y + (leyenda ? 16 : 8), { width: ancho, align: 'center', lineBreak: false });
      }
      doc.end();
    },
  };
  return d;
}
module.exports = { crear, acento, estado, dia, momento, gs, num, edad, C };
