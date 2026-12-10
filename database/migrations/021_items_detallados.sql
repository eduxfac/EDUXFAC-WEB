BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE venta_detalles ADD COLUMN IF NOT EXISTS item_detallado jsonb;
ALTER TABLE venta_detalles ALTER COLUMN producto_id DROP NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='venta_item_detallado_valido' AND conrelid='venta_detalles'::regclass) THEN
  ALTER TABLE venta_detalles ADD CONSTRAINT venta_item_detallado_valido CHECK (
   (producto_id IS NOT NULL AND item_detallado IS NULL) OR
   (producto_id IS NULL AND lote_id IS NULL AND factor_unidades=1 AND item_detallado IS NOT NULL
    AND jsonb_typeof(item_detallado)='object'
    AND coalesce(item_detallado->>'descripcion','')<>''
    AND length(item_detallado->>'descripcion')<=250
    AND coalesce(item_detallado->>'tipo_item','') IN ('PRODUCTO','SERVICIO')
    AND coalesce(item_detallado->>'unidad','') IN ('NIU','ZZ','KGM','LTR','MTR')
    AND coalesce(item_detallado->>'tipo_afectacion_igv','') IN ('10','20','30')));
 END IF;
END $$;
-- Catalogue validation remains unchanged for every linked product.
DROP TRIGGER IF EXISTS catalogo_operacion_sucursal ON venta_detalles;
CREATE TRIGGER catalogo_operacion_sucursal BEFORE INSERT OR UPDATE ON venta_detalles
 FOR EACH ROW WHEN (NEW.producto_id IS NOT NULL) EXECUTE FUNCTION proteger_catalogo_operacion();
-- Read-only projection for sales reports. Manual lines never become catalogue products.
CREATE OR REPLACE VIEW venta_conceptos WITH (security_invoker=true) AS
 SELECT id,empresa_id,codigo_interno,codigo_barras,nombre,tipo_item,unidad_medida,tipo_afectacion_igv FROM productos
 UNION ALL
 SELECT d.id,v.empresa_id,'ITEM-'||d.id::text,NULL::varchar,
  d.item_detallado->>'descripcion',d.item_detallado->>'tipo_item',d.presentacion_venta,
  d.item_detallado->>'tipo_afectacion_igv'
 FROM venta_detalles d JOIN ventas v ON v.id=d.venta_id WHERE d.producto_id IS NULL AND d.item_detallado IS NOT NULL;
INSERT INTO eduxfac_migraciones(nombre) VALUES('items_detallados_20261209') ON CONFLICT DO NOTHING;
COMMIT;
