// La clínica 1 es la cuenta técnica de DOVA (es_plataforma, 0067) y no tiene página pública.
// Las pruebas que abren enlaces de pacientes de esa clínica la tratan como una clínica común mientras corren.
const comoClinica = (db) => db.query('UPDATE clinicas SET es_plataforma=false WHERE id=1');
const reponerClinica = (db) => db.query('UPDATE clinicas SET es_plataforma=true WHERE id=1');
module.exports = { comoClinica, reponerClinica };
