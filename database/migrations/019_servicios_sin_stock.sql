BEGIN;
ALTER TABLE productos ADD COLUMN IF NOT EXISTS tipo_item text NOT NULL DEFAULT 'PRODUCTO'
 CHECK(tipo_item IN ('PRODUCTO','SERVICIO'));
ALTER TABLE productos ADD COLUMN IF NOT EXISTS costo_servicio numeric(18,8) NOT NULL DEFAULT 0 CHECK(costo_servicio>=0);
DO $constraint$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='productos'::regclass AND conname='servicio_sin_stock') THEN
  ALTER TABLE productos ADD CONSTRAINT servicio_sin_stock CHECK(tipo_item<>'SERVICIO' OR
   (requiere_lote=false AND stock_minimo=0 AND stock_maximo=0 AND unidad_medida='SERVICIO' AND codigo_barras IS NULL));
 END IF;
END $constraint$;
CREATE OR REPLACE FUNCTION proteger_tipo_catalogo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.tipo_item IS DISTINCT FROM NEW.tipo_item THEN
  RAISE EXCEPTION 'No se puede convertir un producto en servicio ni un servicio en producto.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tipo_catalogo_inmutable ON productos;
CREATE TRIGGER tipo_catalogo_inmutable BEFORE UPDATE OF tipo_item ON productos FOR EACH ROW EXECUTE FUNCTION proteger_tipo_catalogo();
CREATE OR REPLACE FUNCTION impedir_stock_servicio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM productos WHERE id=NEW.producto_id AND tipo_item='SERVICIO') THEN
  RAISE EXCEPTION 'Los servicios no manejan stock, compras ni lotes.' USING ERRCODE='23514';
 END IF;
 IF TG_TABLE_NAME='transferencia_detalles' THEN
  IF EXISTS(SELECT 1 FROM productos WHERE id=NEW.producto_destino_id AND tipo_item='SERVICIO') THEN
   RAISE EXCEPTION 'No se puede transferir stock a un servicio.' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
DO $triggers$ DECLARE item text; BEGIN
 FOREACH item IN ARRAY ARRAY['lotes','movimientos_inventario','compra_detalles','ajustes_inventario','orden_compra_detalles','solicitud_interna_detalles','transferencia_detalles'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS servicio_no_stock ON %I',item);
  EXECUTE format('CREATE TRIGGER servicio_no_stock BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION impedir_stock_servicio()',item);
 END LOOP;
END $triggers$;
INSERT INTO eduxfac_migraciones(nombre) VALUES('servicios_sin_stock_20261208') ON CONFLICT DO NOTHING;
COMMIT;
