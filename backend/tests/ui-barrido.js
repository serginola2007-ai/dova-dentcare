/* global document, window, innerWidth, DovaApp */
/* Barrido: abre cada sección y pestaña del menú con cada rol, en notebook (1280x640) y celular (360x740).
   Falla si hay errores de página, respuestas 4xx/5xx de la API, desborde, texto roto (undefined, NaN) o una sección vacía.
   Uso: DATABASE_URL, DOVA_URL, PLAYWRIGHT_MODULE, CHROMIUM_PATH, SLUG (san-roque), PREFIJO (m_) y CLAVE (admin) de los usuarios de cada rol. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); const { Pool } = require('pg');
const U = process.env.DOVA_URL || 'http://localhost:4500'; const SLUG = process.env.SLUG || 'san-roque'; const PREFIJO = process.env.PREFIJO || 'm_'; const CLAVE = process.env.CLAVE || 'admin'; let fallas = 0;

(async()=>{const db=new Pool({connectionString:process.env.DATABASE_URL});const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});let vistas=0;
for(const [vn,vp,mob] of [['note',{width:1280,height:640},false],['cel',{width:360,height:740},true]])for(const r of (process.env.ROLES||'admin,gerente,odontologo,recepcion,asistente,helpdesk').split(',')){
 await db.query('delete from login_intentos');const ctx=await b.newContext({viewport:vp,isMobile:mob,hasTouch:mob});const p=await ctx.newPage();let ruta='login';
 const ev=(t)=>{fallas++;console.log(`MAL ${vn} ${r} ${ruta}: ${t}`);};
 p.on('pageerror',e=>ev('ERROR '+e.message.slice(0,160)));p.on('response',x=>{if(x.status()>=400&&/\/api\//.test(x.url()))ev(x.status()+' '+x.url().replace(U,''))});
 await p.goto(U+'/mecanico/index.html?clinica='+SLUG);await p.fill('#login-username',PREFIJO+r);await p.fill('#login-password',CLAVE);await p.click('#form-login button[type=submit]');await p.waitForTimeout(2500);
 const rutas=await p.evaluate(()=>[...new Set([...document.querySelectorAll('#menu-root [data-ruta]')].map(e=>JSON.stringify([e.dataset.ruta,e.dataset.sub||''])))].map(x=>JSON.parse(x)));
 await p.goto(U+'/mecanico/index.html?ventana=1#configuracion');await p.waitForTimeout(1200);
 for(const [q,s] of rutas){ruta=q+(s?'/'+s:'');await p.evaluate(([a,c])=>{window.DovaSubPendiente=c||undefined;return DovaApp.navegar(a)},[q,s]).catch(e=>ev('NAV '+e.message.slice(0,120)));await p.waitForTimeout(650);vistas++;
  const d=await p.evaluate(()=>{const w=innerWidth;const t=document.body.innerText;return{o:document.documentElement.scrollWidth-w,x:(t.match(/.{0,30}(undefined|NaN|\[object|Invalid Date|null null).{0,30}/)||[])[0],v:(document.querySelector('.dova-main')||document.body).innerText.trim().length,c:/Cargando…\s*$/.test((document.querySelector('.dova-main')||document.body).innerText)}});
  if(d.o>0)ev('DESBORDE '+d.o);if(d.x)ev('TEXTO '+d.x);if(d.v<15)ev('VACÍA');if(d.c)ev('SIGUE CARGANDO');}
 console.log(`-- ${vn} ${r}: ${rutas.length} secciones`);await ctx.close();}
console.log(`${vistas} vistas, ${fallas} fallas`);await b.close();await db.end();process.exit(fallas||!vistas?1:0);})();
