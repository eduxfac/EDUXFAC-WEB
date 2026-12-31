# Requerimiento de compra: cantidades, limpieza y desplazamiento

Publicado en app.eduxfac.com el 30/12/2026 a las 19:52 (Lima),
31/12/2026 a las 00:52 UTC.

- Cantidades a pedir de 22 px al ingresarlas y 24 px en el requerimiento generado.
  Stock actual y mínimo se muestran en 19 px y negrita.
- «Limpiar requerimiento» está disponible junto a Generar y en la lista generada.
  Pide confirmación, elimina las cantidades de todas las páginas y cierra
  el documento informativo. Cancelar conserva la selección y el documento.
  Limpiar no borra compras registradas ni modifica existencias.
- Al generar correctamente se desplaza la página hasta el resumen y se le da
  foco, respetando la cabecera fija. No desplaza la página si la generación falla,
  si el usuario cambia de módulo/sucursal o si cambia las cantidades mientras espera.

Las cantidades limpiadas no reaparecen al refrescar o cambiar de página. La
versión del borrador impide que una generación en curso restaure un pedido
limpiado. Si cambian las cantidades mientras se confirma la limpieza, se exige
volver a pulsar el botón para no descartar una edición posterior.

Se conservan las cantidades manuales, la paginación, la actualización automática,
los permisos existentes y el carácter informativo de generar/exportar/imprimir.
Los archivos JavaScript y CSS tienen URL con versión para renovar la caché.

Validación: 26 pruebas existentes de UI y API aprobadas con PostgreSQL WASM;
tres comprobaciones completas en Chrome con 103 candidatos y dos páginas:
tamaños y desplazamiento, cancelación de limpieza y limpieza completa sin
cambiar stock. Sin excepciones JavaScript.

Publicados únicamente `public/index.html`, `public/purchase-requirement.js`
y `public/desktop-responsive.css`. Respaldo de archivos y PostgreSQL validado
con SHA256 y `pg_restore --list`:
`/home/eduxadmin/requirement-usability-20261230-1798678355996`.
Se reinició únicamente `eduxfac-web-git.service`. Hashes de HTML, CSS y scripts,
CSP, salud y presencia de los botones verificados por HTTP interno y público.
Los demás archivos de aplicación permanecieron intactos. Sin migraciones ni
modificaciones a registros reales.

Evidencias: `../outputs/requirement-usability-20261230/DEPLOYMENT_RESULT.json`,
`BROWSER_RESULT.json` y `generated-and-scrolled.png` en la misma carpeta.

## Números en recuadros

Publicado el 30/12/2026 a las 20:01 (Lima), 31/12/2026 a las 01:01 UTC.
Stock actual, mínimo y cantidad solicitada se muestran en recuadros con borde
y fondo de color. Stock usa los mismos umbrales de Ventas: hasta 10 rojo,
hasta 20 ámbar y más de 20 verde. Mínimo y pedido usan tonos azules. Los
campos editables conservan tamaño grande con borde y fondo azul claro.

Diez pruebas UI existentes aprobadas y tres verificaciones del navegador
sintético confirmaron que generación, desplazamiento y limpieza se conservan.
Respaldo validado de archivos y PostgreSQL:
`/home/eduxadmin/requirement-number-badges-20261230-1798678893235`.
HTML, JavaScript y CSS verificados por hash; `/requerimientos` y salud HTTP 200,
CSP válido y demás archivos de aplicación intactos.
Evidencia: `../outputs/requirement-number-badges-20261230/DEPLOYMENT_RESULT.json`,
`PUBLIC_VERIFICATION.json` y `generated-and-scrolled.png` en esa carpeta.
