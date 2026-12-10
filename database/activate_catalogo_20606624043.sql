-- Explicit activation for the requested company. No product IDs or history are rewritten.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE productos,producto_sucursal,precios_producto IN SHARE ROW EXCLUSIVE MODE;
DO $activate$ DECLARE company uuid; total integer; BEGIN
 SELECT id INTO STRICT company FROM empresas WHERE ruc='20606624043';
 IF (SELECT catalogo_por_sucursal FROM empresas WHERE id=company) THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM productos p WHERE p.empresa_id=company AND (SELECT count(*) FROM producto_sucursal ps WHERE ps.producto_id=p.id)<>1) THEN
  RAISE EXCEPTION 'Hay productos sin sucursal o compartidos. Requieren una migración explícita antes de activar.';
 END IF;
 SELECT count(*) INTO total FROM productos WHERE empresa_id=company;
 UPDATE productos p SET catalogo_sucursal_id=(SELECT ps.sucursal_id FROM producto_sucursal ps WHERE ps.producto_id=p.id) WHERE empresa_id=company;
 IF EXISTS(SELECT 1 FROM precios_producto pp JOIN productos p ON p.id=pp.producto_id WHERE p.empresa_id=company AND pp.sucursal_id IS NOT NULL AND pp.sucursal_id<>p.catalogo_sucursal_id) THEN
  RAISE EXCEPTION 'Hay precios vinculados a otra sucursal. Activación cancelada.';
 END IF;
 UPDATE precios_producto pp SET sucursal_id=p.catalogo_sucursal_id FROM productos p WHERE p.id=pp.producto_id AND p.empresa_id=company AND pp.sucursal_id IS NULL;
 UPDATE empresas SET catalogo_por_sucursal=true WHERE id=company;
 INSERT INTO auditoria(empresa_id,accion,entidad,entidad_id,detalle) VALUES(company,'ACTIVAR_CATALOGO_SUCURSAL','empresas',company,jsonb_build_object('productos_preservados',total));
END $activate$;
COMMIT;
