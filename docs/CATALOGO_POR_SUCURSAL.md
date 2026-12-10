# Catálogos independientes por sucursal

Para la empresa con RUC 20606624043, cada producto pertenece a una sucursal. Los códigos internos, nombres, códigos de barras, precios, equivalencias, compras, costos y existencias se administran dentro de ese catálogo. La identidad se puede repetir entre locales, pero no entre productos distintos del mismo local.

## Implementación

- `empresas.catalogo_por_sucursal` habilita la modalidad por empresa. Las demás empresas conservan su modalidad anterior.
- `productos.catalogo_sucursal_id` identifica el local propietario. La propiedad no se puede cambiar después de asignarse.
- Los índices únicos conservan sus nombres, incorporando la sucursal al espacio de identidad. Los registros de empresas anteriores con propietario nulo conservan la unicidad por empresa.
- La creación, generación de códigos, edición y validación del inventario inicial consultan únicamente el catálogo seleccionado. El formulario permite introducir un código propio al crear un producto en esta modalidad.
- Las comprobaciones de base de datos impiden vincular productos, lotes, precios o detalles de operaciones a otro local.
- Las transferencias requieren seleccionar el producto equivalente del destino. Se conserva su precio. La entrada y salida usan sus respectivos identificadores. No se convierten automáticamente unidades, concentraciones ni presentaciones distintas.
- Las solicitudes internas usan los productos del local solicitante. La atención valida los productos de destino y las cantidades pendientes completas.
- Se mantiene el aislamiento por empresa y se adapta la comprobación RLS de transferencias al producto de destino.

## Migración

La migración estructural es `database/migrations/017_catalogo_independiente_sucursal.sql`. La activación explícita de la empresa solicitada está en `database/activate_catalogo_20606624043.sql`.

La activación exige que cada producto existente tenga exactamente una vinculación de sucursal. Si un producto está compartido o no tiene local, se cancela la transacción: no se adivina su propietario. Para la empresa solicitada se comprobaron 1.547 productos con vinculación única antes del despliegue. Se conservan sus identificadores y el historial. Los precios globales existentes se asignan a su único local conservando sus importes.

El despliegue crea un respaldo PostgreSQL y de los archivos afectados. Compara huellas de productos, vínculos, lotes, movimientos, precios, ventas, compras y productos de las otras empresas antes y después de activar. Las verificaciones posteriores usan consultas autenticadas de lectura y una prueba de unicidad dentro de una transacción que se revierte.

No cargar el borrador de Cultura preparado para unificar con Surihuaylla: corresponde al criterio anterior. El archivo original de Cultura debe recibir códigos propios, conservando Stock del lote, costos, precios, lotes y vencimientos. Los duplicados que existan dentro del propio archivo de Cultura siguen necesitando revisión.

## Verificación

Pruebas nuevas: `tests/independent-branch-catalog.test.js` y `tests/branch-catalog-ui.test.js`. Incluyen activación conservadora, identidad repetida entre locales, precios y compras distintos, importación, edición, transferencias, solicitudes, generación de código, reparación de metadatos, conservación de otra empresa y FORCE RLS con un rol sin privilegios. El modo nativo usa exclusivamente un clúster temporal ficticio en `tests/.native-catalog/`.

También se verificaron productos, formularios, vencimientos sin lote, conteo físico, catálogos, aislamiento entre empresas y rentabilidad con las pruebas existentes. La ruta de la fixture de Panel se corrigió para usar el proyecto hermano del checkout actual.

Dos expectativas antiguas de `initial-inventory.test.js` ya fallaban en la copia anterior al cambio: autorización delegada por sucursal y texto exacto del encabezado en mayúsculas. Se reprodujeron en la copia de referencia y no se modificaron esas reglas ajenas al alcance.
