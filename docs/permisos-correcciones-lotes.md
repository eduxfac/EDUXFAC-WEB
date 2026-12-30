# Permisos opcionales para corregir vencimiento y costo

Publicado en app.eduxfac.com el 30/12/2026 a las 17:53 (Lima), 22:53 UTC.

En Configuración → Permisos, seleccionar el usuario y habilitar por separado
en la columna Editar:

- Modificar fecha de vencimiento.
- Modificar costo de compra.

Ambos permisos están desactivados por defecto para usuarios no administradores.
Al habilitar alguno se concede también lectura de Inventario, sin habilitar
ajustes de stock ni edición general de productos. El Administrador conserva
las correcciones en su sucursal sin necesitar estos permisos.

Los permisos se guardan por usuario, como los demás de esa pantalla. Solo
operan sobre sucursales activas de su empresa a las que tiene acceso. Ser
administrador en otra sucursal, ver costos o tener edición general de Inventario
no sustituye el permiso específico. Una misma sesión pierde acceso al revocarlo.
No se asignaron permisos a usuarios reales durante la publicación.

Los dos botones están disponibles en Inventario actual al buscar el producto.
La corrección de costo abre un formulario independiente, exige motivo y conserva
stock, precisión y conciliación. No requiere permiso general para editar
productos. Concederla permite conocer el costo operativo en ese formulario,
sin habilitar la consulta general de costos, ganancias ni reportes financieros.
Las correcciones mantienen las auditorías con el usuario que las efectuó.

Implementación: capacidades `lotExpiryEdit.editar` y `purchaseCostEdit.editar`
en `usuario_permisos`, sin migraciones. Autorización en middleware y dentro
de la transacción, contra usuario activo, empresa, sucursal y rol o permiso.
La interfaz actualiza los botones y cierra formularios al perder el permiso.
Los formularios incluyen versión en la URL de sus scripts.

Validación sintética: 77 pruebas únicas de permisos, correcciones, auditoría,
reversión, fechas, búsquedas, aislamiento y CSP; cuatro comprobaciones de Chrome
de configuración, corrección por vendedor y revocación, sin excepciones.
Pruebas nuevas: `tests/delegated-lot-corrections.test.js` y
`tests/delegated-lot-corrections-browser.mjs`.

Respaldo validado de archivos y PostgreSQL:
`/home/eduxadmin/delegated-lot-edits-20261230-1798671211103`.
Copia PostgreSQL comprobada mediante `pg_restore --list` y SHA256.
Solo se reinició `eduxfac-web-git.service`. Inventario y salud HTTP 200;
HTML y ambos scripts con hashes esperados; CSP válido; rutas anónimas HTTP 401.
El resto de archivos de aplicación permanece intacto.

Evidencias locales: `../outputs/delegated-lot-edits-20261230/DEPLOYMENT_RESULT.json`,
`BROWSER_RESULT.json`, `permission-options.png` y `seller-cost-correction.png`.
