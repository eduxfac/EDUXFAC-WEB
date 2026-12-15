# Búsqueda de productos: respuestas atrasadas

Una búsqueda anterior podía terminar después de la búsqueda vigente y reemplazar
sus resultados. Se reprodujo el caso «i» → «isana», con la respuesta amplia de
«i» llegando al final y mostrando productos ajenos a la búsqueda actual.

El listado ahora acepta únicamente la respuesta correspondiente a la consulta
más reciente, al texto actual, a la sucursal y a la sesión vigentes. Al escribir
o cambiar de sucursal se invalidan las consultas anteriores y se retiran sus
filas, impidiendo editar resultados que ya no corresponden al buscador.

Publicado por autorización expresa del usuario en app.eduxfac.com el 14/12/2026
a las 21:29 (Lima). Commit del cambio: ba541c7.

Validación: 52 pruebas locales aprobadas y 8 pruebas de concurrencia ejecutadas
en el servidor sobre el HTML candidato. HTTP interno y público 200, CSP válida,
API sin sesión 401. Se reemplazó solo public/index.html; otros 149 archivos
conservaron sus hashes. No se modificaron datos de negocio ni se añadieron
migraciones o instaladores.

Respaldo de fuente y base WEB:
`/home/eduxadmin/product-search-20261215T022859Z`.
Archivo PostgreSQL verificado mediante pg_restore --list y SHA256.
La publicación conserva el estado Git previo del VPS y permite reversión.
