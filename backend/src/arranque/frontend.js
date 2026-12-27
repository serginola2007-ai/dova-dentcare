/* Pantallas de DOVA servidas por este mismo servidor (un solo servicio, una sola dirección, sin CORS).
   Si la carpeta frontend/ no está (por ejemplo si el front se publica aparte), no se sirve nada. */
const express = require('express');
const path = require('path');
const fs = require('fs');
const archivos = require('./archivos');

function servirFrontend(app) {
  const carpetaFrontend = process.env.FRONTEND_DIR || path.join(__dirname, '..', '..', '..', 'frontend');
  if (fs.existsSync(path.join(carpetaFrontend, 'mecanico', 'index.html'))) {
    // Mismo origen: la API está en /api del propio servidor.
    app.get('/app/core/config.js', (req, res) => {
      res.type('application/javascript').set('Cache-Control', req.query.v === archivos.VERSION_CONFIG ? 'public, max-age=31536000, immutable' : 'no-cache').send(archivos.CONFIG);
    });
    // Página web de la clínica: /web/ (con WEB_EN_INICIO=true también es la página de inicio).
    // La dirección principal muestra la página de DOVA (planes y contacto); el personal entra por /mecanico/.
    // La app instalada (?app=1, también las instaladas antes de este cambio) va directo al sistema, sin pasar por la página.
    app.get('/', (req, res) => {
      if (req.query.app !== undefined) return res.redirect(302, '/mecanico/');
      return res.redirect(302, process.env.WEB_EN_INICIO === 'true' ? '/web/' : '/dova/');
    });
    // Página propia de cada clínica: /c/<código>/ son los mismos archivos de /web/ (web.js toma el código de la dirección).
    app.get(/^\/c\/([a-z0-9][a-z0-9-]*)$/i, (req, res) => res.redirect(301, `/c/${req.params[0].toLowerCase()}/`));
    // El HTML sale con el nombre de la clínica: así se ve bien al compartir el enlace por WhatsApp y en los buscadores.
    app.get(/^\/c\/([a-z0-9][a-z0-9-]*)\/([a-z-]+\.html)?$/, async (req, res, next) => {
      try {
        const archivo = path.join(carpetaFrontend, 'web', req.params[1] || 'index.html');
        if (!fs.existsSync(archivo)) return next();
        const { html, encontrada } = await require('../modules/web/web.compartir').conNombre(await fs.promises.readFile(archivo, 'utf8'), req.params[0], req.params[1] || '');
        return res.status(encontrada ? 200 : 404).type('html').set('Cache-Control', 'no-cache').send(archivos.versionar(html, carpetaFrontend, path.dirname(archivo)));
      } catch (e) { return next(e); }
    });
    app.use(/^\/c\/[a-z0-9][a-z0-9-]*(?=\/)/, archivos.conVersion(path.join(carpetaFrontend, 'web')));
    app.use(/^\/c\/[a-z0-9][a-z0-9-]*(?=\/)/, express.static(path.join(carpetaFrontend, 'web'), {
      index: 'index.html', redirect: false,
      setHeaders: (res, archivo) => res.setHeader('Cache-Control', archivo.endsWith('.html') ? 'no-cache' : 'public, max-age=300'),
    }));
    app.get(/^\/dova$/, (req, res) => res.redirect(301, '/dova/'));
    app.get(/^\/web$/, (req, res) => res.redirect(301, '/web/'));
    // DOVA tiene un solo diseño: los enlaces viejos a los otros diseños llevan al actual (el # se conserva en el navegador).
    app.get(/^\/(moderno|minimalista|tecnico)(\/.*)?$/, (req, res) => res.redirect(301, '/mecanico/'));
    app.get(/^\/mecanico$/, (req, res) => res.redirect(301, '/mecanico/'));
    app.use(archivos.conVersion(carpetaFrontend));
    app.use(archivos.pagina(carpetaFrontend));
    app.use(express.static(carpetaFrontend, {
      index: 'index.html',
      setHeaders: (res, archivo) => {
        // El HTML se revalida siempre (así una actualización llega enseguida);
        // el resto se cachea poco para no servir versiones viejas.
        // El service worker y el manifiesto de la app se revalidan siempre.
        const siempreFresco = archivo.endsWith('.html') || archivo.endsWith('sw.js') || archivo.endsWith('.webmanifest');
        res.setHeader('Cache-Control', siempreFresco ? 'no-cache' : 'public, max-age=300');
        if (archivo.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
      },
    }));
  }
}

module.exports = { servirFrontend };
