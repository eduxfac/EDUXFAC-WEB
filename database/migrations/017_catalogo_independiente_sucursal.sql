-- Product identities may be scoped to one branch. Legacy companies keep their namespace.
BEGIN;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS catalogo_por_sucursal boolean NOT NULL DEFAULT false;
ALTER TABLE productos ADD COLUMN IF NOT EXISTS catalogo_sucursal_id uuid REFERENCES sucursales(id);
ALTER TABLE transferencia_detalles ADD COLUMN IF NOT EXISTS producto_destino_id uuid REFERENCES productos(id);
DO $constraints$ DECLARE item record; BEGIN
 FOR item IN SELECT conname FROM pg_constraint WHERE conrelid='productos'::regclass AND contype='u'
 AND pg_get_constraintdef(oid)='UNIQUE (empresa_id, codigo_interno)'
 LOOP EXECUTE format('ALTER TABLE productos DROP CONSTRAINT %I',item.conname); END LOOP;
END $constraints$;
DROP INDEX IF EXISTS uq_productos_empresa_codigo_interno_normalizado;
DROP INDEX IF EXISTS uq_productos_empresa_barcode_normalizado;
DROP INDEX IF EXISTS uq_productos_empresa_nombre_normalizado;
DROP INDEX IF EXISTS uq_productos_empresa_codigo_anterior;
CREATE UNIQUE INDEX uq_productos_empresa_codigo_interno_normalizado ON productos
 (empresa_id,coalesce(catalogo_sucursal_id,'00000000-0000-0000-0000-000000000000'::uuid),btrim(codigo_interno));
CREATE UNIQUE INDEX uq_productos_empresa_barcode_normalizado ON productos
 (empresa_id,coalesce(catalogo_sucursal_id,'00000000-0000-0000-0000-000000000000'::uuid),btrim(codigo_barras))
 WHERE nullif(btrim(coalesce(codigo_barras,'')),'') IS NOT NULL;
CREATE UNIQUE INDEX uq_productos_empresa_nombre_normalizado ON productos
 (empresa_id,coalesce(catalogo_sucursal_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(regexp_replace(btrim(nombre),'\s+',' ','g')));
CREATE UNIQUE INDEX uq_productos_empresa_codigo_anterior ON productos
 (empresa_id,coalesce(catalogo_sucursal_id,'00000000-0000-0000-0000-000000000000'::uuid),codigo_anterior)
 WHERE codigo_anterior IS NOT NULL AND btrim(codigo_anterior)<>'';
CREATE OR REPLACE FUNCTION proteger_catalogo_producto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.catalogo_sucursal_id IS NOT NULL AND
 (OLD.catalogo_sucursal_id IS DISTINCT FROM NEW.catalogo_sucursal_id OR OLD.empresa_id<>NEW.empresa_id) THEN
  RAISE EXCEPTION 'La sucursal propietaria del producto no se puede cambiar.' USING ERRCODE='23514';
 END IF;
 IF (SELECT catalogo_por_sucursal FROM empresas WHERE id=NEW.empresa_id) AND NEW.catalogo_sucursal_id IS NULL THEN
  RAISE EXCEPTION 'El producto requiere una sucursal propietaria.' USING ERRCODE='23514';
 END IF;
 IF NEW.catalogo_sucursal_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sucursales WHERE id=NEW.catalogo_sucursal_id AND empresa_id=NEW.empresa_id) THEN
  RAISE EXCEPTION 'La sucursal del producto pertenece a otra empresa.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS catalogo_producto_propietario ON productos;
CREATE TRIGGER catalogo_producto_propietario BEFORE INSERT OR UPDATE OF empresa_id,catalogo_sucursal_id ON productos FOR EACH ROW EXECUTE FUNCTION proteger_catalogo_producto();
CREATE OR REPLACE FUNCTION proteger_catalogo_operacion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id uuid; company_id uuid; branch_id uuid;
BEGIN
 SELECT catalogo_sucursal_id,empresa_id INTO owner_id,company_id FROM productos WHERE id=NEW.producto_id;
 IF TG_TABLE_NAME IN ('producto_sucursal','lotes','movimientos_inventario','ajustes_inventario','precios_producto') THEN branch_id:=NEW.sucursal_id;
 ELSIF TG_TABLE_NAME='compra_detalles' THEN SELECT sucursal_id INTO branch_id FROM compras WHERE id=NEW.compra_id;
 ELSIF TG_TABLE_NAME='venta_detalles' THEN SELECT sucursal_id INTO branch_id FROM ventas WHERE id=NEW.venta_id;
 ELSIF TG_TABLE_NAME='orden_compra_detalles' THEN SELECT sucursal_id INTO branch_id FROM ordenes_compra WHERE id=NEW.orden_compra_id;
 ELSIF TG_TABLE_NAME='solicitud_interna_detalles' THEN SELECT sucursal_solicitante_id INTO branch_id FROM solicitudes_internas WHERE id=NEW.solicitud_id;
 END IF;
 IF owner_id IS NOT NULL AND owner_id IS DISTINCT FROM branch_id THEN
  RAISE EXCEPTION 'El producto pertenece al catálogo de otra sucursal.' USING ERRCODE='23514';
 END IF;
 IF branch_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sucursales WHERE id=branch_id AND empresa_id=company_id) THEN
  RAISE EXCEPTION 'Producto y sucursal deben pertenecer a la misma empresa.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
DO $triggers$ DECLARE table_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['producto_sucursal','lotes','movimientos_inventario','ajustes_inventario','precios_producto','compra_detalles','venta_detalles','orden_compra_detalles','solicitud_interna_detalles'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS catalogo_operacion_sucursal ON %I',table_name);
  EXECUTE format('CREATE TRIGGER catalogo_operacion_sucursal BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION proteger_catalogo_operacion()',table_name);
 END LOOP;
END $triggers$;
CREATE OR REPLACE FUNCTION proteger_catalogo_transferencia() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source_branch uuid; destination_branch uuid; owner_id uuid; company_id uuid;
BEGIN
 SELECT catalogo_sucursal_id,empresa_id INTO owner_id,company_id FROM productos WHERE id=NEW.producto_id;
 IF owner_id IS NULL THEN RETURN NEW; END IF;
 SELECT sucursal_origen_id,sucursal_destino_id INTO source_branch,destination_branch FROM transferencias WHERE id=NEW.transferencia_id AND empresa_id=company_id;
 IF owner_id IS DISTINCT FROM source_branch OR NOT EXISTS(SELECT 1 FROM productos p JOIN lotes l ON l.producto_id=p.id
  WHERE p.id=NEW.producto_destino_id AND p.empresa_id=company_id AND p.catalogo_sucursal_id=destination_branch AND l.id=NEW.lote_destino_id AND l.sucursal_id=destination_branch)
  OR NOT EXISTS(SELECT 1 FROM lotes WHERE id=NEW.lote_origen_id AND producto_id=NEW.producto_id AND sucursal_id=source_branch) THEN
  RAISE EXCEPTION 'Los productos y lotes de la transferencia no corresponden a sus sucursales.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS catalogo_transferencia_sucursales ON transferencia_detalles;
CREATE TRIGGER catalogo_transferencia_sucursales BEFORE INSERT OR UPDATE ON transferencia_detalles FOR EACH ROW EXECUTE FUNCTION proteger_catalogo_transferencia();
-- Preserve the installed tenant visibility condition and role grants. The write
-- check still validates both lots, both companies and both branch identities.
DO $rls$ DECLARE visibility text; BEGIN
 SELECT pg_get_expr(polqual,polrelid) INTO visibility FROM pg_policy WHERE polrelid='transferencia_detalles'::regclass AND polname='f10_tenant';
 IF visibility IS NOT NULL THEN
  EXECUTE 'ALTER POLICY f10_tenant ON transferencia_detalles WITH CHECK (('||visibility||') AND EXISTS (
   SELECT 1 FROM transferencias t JOIN productos source ON source.id=transferencia_detalles.producto_id AND source.empresa_id=t.empresa_id
   JOIN productos destination ON destination.id=coalesce(transferencia_detalles.producto_destino_id,transferencia_detalles.producto_id) AND destination.empresa_id=t.empresa_id
   WHERE t.id=transferencia_detalles.transferencia_id
   AND (source.catalogo_sucursal_id IS NULL OR source.catalogo_sucursal_id=t.sucursal_origen_id)
   AND (destination.catalogo_sucursal_id IS NULL OR destination.catalogo_sucursal_id=t.sucursal_destino_id)
   AND (transferencia_detalles.lote_origen_id IS NULL OR EXISTS(SELECT 1 FROM lotes l WHERE l.id=transferencia_detalles.lote_origen_id AND l.producto_id=source.id AND l.sucursal_id=t.sucursal_origen_id))
   AND (transferencia_detalles.lote_destino_id IS NULL OR EXISTS(SELECT 1 FROM lotes l WHERE l.id=transferencia_detalles.lote_destino_id AND l.producto_id=destination.id AND l.sucursal_id=t.sucursal_destino_id))))';
 END IF;
END $rls$;
INSERT INTO eduxfac_migraciones(nombre) VALUES('catalogo_independiente_20261128') ON CONFLICT DO NOTHING;
COMMIT;
