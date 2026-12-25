/* Documentación de la API: se dibuja desde openapi.json, que sale del mismo código que atiende los pedidos. */
(async () => {
  const caja = document.getElementById('api-operaciones'); document.querySelector('[data-base]').textContent = window.location.origin;
  const el = (tag, texto, clase) => { const e = document.createElement(tag); if (texto) e.textContent = texto; if (clase) e.className = clase; return e; };
  const tipo = (s) => { if (s.enum) return s.enum.join(' | '); const t = { integer: 'número entero', number: 'número', boolean: 'sí o no', array: 'lista', object: 'objeto', string: 'texto' }[s.type]; return { date: 'fecha', 'date-time': 'fecha y hora (ISO 8601)', email: 'correo' }[s.format] || (s.example ? `texto, como ${s.example}` : t); };
  const medida = (s) => (s.maxLength ? `hasta ${s.maxLength} letras` : s.maximum ? `de ${s.minimum} a ${s.maximum}` : '');
  function tabla(titulo, filas) {
    const d = document.createDocumentFragment(); d.append(el('h4', titulo)); const w = el('div', '', 'api-tabla'); const t = el('table'); const h = el('tr'); ['Dato', 'Tipo', 'Detalle'].forEach((x) => { const th = el('th', x); th.scope = 'col'; h.append(th); }); const th = el('thead'); th.append(h); const b = el('tbody');
    for (const [k, s, obligatorio, nota] of filas) { const tr = el('tr'); const td = el('td'); td.append(el('code', k)); tr.append(td, el('td', tipo(s)), el('td', [obligatorio ? 'Obligatorio' : '', medida(s), s.default !== undefined ? `si falta, ${s.default}` : '', nota || s.description || ''].filter(Boolean).join('. '))); b.append(tr); }
    t.append(th, b); w.append(t); d.append(w); return d;
  }
  try {
    const r = await fetch('/api/publica/v1/openapi.json'); if (!r.ok) throw new Error(); const doc = await r.json(); const dl = document.getElementById('api-permisos');
    for (const [k, t] of Object.entries(doc['x-permisos'])) { const dt = el('dt'); dt.append(el('code', k)); dl.append(dt, el('dd', t)); }
    caja.textContent = '';
    for (const [ruta, metodos] of Object.entries(doc.paths)) for (const [metodo, o] of Object.entries(metodos)) {
      const s = el('details', '', 'api-op'); const sum = el('summary'); sum.append(el('span', metodo.toUpperCase(), `api-met api-${metodo}`), el('code', ruta), el('span', o.summary, 'api-res')); s.append(sum); if (o.description) s.append(el('p', o.description)); s.append(el('p', o['x-permiso'] ? `Permiso: ${o['x-permiso']}` : 'Con cualquier clave.', 'api-perm'));
      const p = o.parameters.filter((x) => x.in !== 'header'); if (p.length) s.append(tabla('En la dirección', p.map((x) => [x.name, x.schema, x.required, x.description]))); if (o.requestBody) { const c = o.requestBody.content['application/json'].schema; s.append(tabla('Qué mandar', Object.entries(c.properties).map(([k, v]) => [k, v, (c.required || []).includes(k)]))); }
      const ok = Object.entries(o.responses).find(([k]) => k < '300'); const sch = ok[1].content['application/json'].schema; const lista = sch.properties.datos && sch.properties.datos.items; s.append(tabla(`Qué devuelve (${ok[0]})${lista ? ', en datos' : ''}`, Object.entries(lista ? lista.properties : sch.properties).map(([k, v]) => [k, v]))); caja.append(s);
    }
  } catch (_e) { caja.textContent = 'No se pudo cargar la lista. Probá de nuevo en un minuto.'; }
})();
