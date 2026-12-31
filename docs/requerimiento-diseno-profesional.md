# Diseño profesional del requerimiento de compra

Publicado en app.eduxfac.com el 30/12/2026 a las 21:07 (Lima),
31/12/2026 a las 02:07 UTC, después de la aprobación visual del usuario.

El módulo incorpora una cabecera azul petróleo con identificación de sucursal,
acentos turquesa, filtros con iconos, tarjetas y tabla compactas. Los recuadros
de stock y mínimo usan 13 px; los campos de cantidad y la cantidad generada,
14 px. Se mantienen las cantidades decimales hasta tres posiciones y los
colores de stock existentes.

Al ingresar una cantidad positiva válida se resalta la fila en turquesa y aparece
una marca junto al campo. Los contadores superior e inferior incluyen las
selecciones de todas las páginas, sin reemplazar el campo mientras se escribe.
Limpiar elimina cantidades, resaltado y contadores con la confirmación existente.
Un cambio de sucursal reinicia el borrador y actualiza su identificación.

La lista mantiene 100 productos por página y agrega acceso numerado a páginas,
con indicadores de rango y página actual. El cuerpo tiene desplazamiento propio
y encabezados fijos. En pantallas pequeñas los filtros se apilan y la tabla se
desplaza horizontalmente dentro de su contenedor.

Se conservan búsqueda, proveedor y filtros de stock, actualización automática,
generación, limpieza, exportación e impresión. Generar sigue desplazando y
enfocando el documento. No se alteraron API, permisos, cálculos, compras ni stock.
Las reglas de estilo se limitan a Requerimiento de compra; las reglas compartidas
excluyen ese módulo para no imponer fondos blancos sobre sus campos turquesa.

Validación: 33 pruebas existentes de UI, API y CSP aprobadas. Cinco verificaciones
de Chrome con PostgreSQL WASM sintético confirmaron números proporcionales,
contadores y paginación, generación y desplazamiento, cancelación y limpieza de
todas las páginas, y contención del ancho en móvil. Sin excepciones JavaScript.

Publicados solo `public/index.html`, `public/desktop-responsive.css` y
`public/purchase-requirement.js`, con nuevas versiones en las URL de los recursos.
Respaldo de archivos y PostgreSQL validado por SHA256 y `pg_restore --list`:
`/home/eduxadmin/requerimiento-profesional-20261230-1798682818619`.
Se reinició únicamente `eduxfac-web-git.service`. Requerimientos y salud HTTP 200,
HTML, JavaScript y CSS con hashes esperados, CSP válido, rutas protegidas sin
sesión HTTP 401 y resto de archivos de aplicación intactos. Sin migraciones.

Evidencias: `../outputs/requerimiento-profesional-20261230/DEPLOYMENT_RESULT.json`,
`PUBLIC_VERIFICATION.json`, `BROWSER_RESULT.json`, `professional-desktop.png`,
`professional-mobile.png` y `generated-and-scrolled.png`.
