/* Config por defecto para desarrollo local (npm start / servidor estático
   local). En Netlify lo regenera scripts/preparar-netlify.js (la API va por el mismo dominio), y
   el propio backend lo sirve con "/api" cuando publica todo junto (ver
   docs/DESPLIEGUE.md), así que no hace falta tocarlo para producción. */
window.DOVA_API_BASE = "http://localhost:4000/api";
