# Reportes de empresa y sucursales

En **Reportes**, un administrador autorizado en todas las sucursales activas puede pulsar **Ver toda la empresa** para consultar el resumen gerencial. **Seleccionar varias sucursales** permite comparar una selección; el selector **Sucursal** mantiene la consulta de un solo local.

Los accesos **Hoy**, **Ayer** y **Este mes** usan la fecha de Perú. Este mes abarca desde el primer día hasta hoy. También puede elegirse cualquier rango con Fecha inicio y Fecha fin. Tras cambiar los filtros, pulse Buscar. Los filtros no cambian la sucursal donde se registran las operaciones.

El resumen incluye ventas netas, número de ventas, unidades, costo, utilidad bruta y compras. Muestra las sucursales sin ventas con cero. La utilidad es bruta, antes de otros gastos. Los totales y el detalle se calculan en una sola consulta para evitar diferencias por ventas concurrentes. Ver ventas abre los documentos de una sucursal conservando el periodo.

Excel y PDF conservan los filtros. El inventario consolidado presenta una fila por producto y sucursal, con precio, mínimo y existencias propios; no une productos por código interno. Las consultas no modifican inventarios, precios ni documentos.

El servidor verifica empresa, asignaciones y roles en cada consulta y exportación. La selección múltiple y los reportes sin sucursal requieren rol Administrador en todas las sucursales activas. Los demás perfiles necesitan una sucursal autorizada explícita y mantienen sus restricciones financieras. La revocación del rol se aplica inmediatamente en el servidor.

Validación: `node tests/consolidated-reports.test.js`; para PostgreSQL nativo aislado en Windows, establecer `EDUXFAC_CATALOG_NATIVE=yes`. `node tests/consolidated-reports-browser.mjs` usa Chrome sin interfaz, perfil temporal y una base ficticia para comprobar escritorio, móvil, filtros, exportación y ocultamiento para cajeros.
