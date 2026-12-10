BEGIN;
ALTER TABLE compras ADD COLUMN IF NOT EXISTS anulada_at timestamptz;
ALTER TABLE compras ADD COLUMN IF NOT EXISTS anulada_por uuid REFERENCES usuarios(id);
ALTER TABLE compras ADD COLUMN IF NOT EXISTS motivo_anulacion text;
CREATE OR REPLACE FUNCTION proteger_documento_compra() RETURNS trigger LANGUAGE plpgsql AS $function$
DECLARE document_owner uuid;
BEGIN
 IF NEW.anulada_at IS NOT NULL THEN
   DELETE FROM compra_documentos_unicos WHERE compra_id=NEW.id;
   RETURN NEW;
 END IF;
 IF NEW.proveedor_id IS NULL OR nullif(btrim(NEW.tipo_documento),'') IS NULL OR nullif(btrim(NEW.serie),'') IS NULL OR nullif(btrim(NEW.numero),'') IS NULL THEN
   IF TG_OP='UPDATE' THEN DELETE FROM compra_documentos_unicos WHERE compra_id=OLD.id; END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' THEN
   IF (NEW.empresa_id,NEW.proveedor_id,upper(btrim(NEW.tipo_documento)),upper(btrim(NEW.serie)),upper(btrim(NEW.numero))) IS NOT DISTINCT FROM
      (OLD.empresa_id,OLD.proveedor_id,upper(btrim(OLD.tipo_documento)),upper(btrim(OLD.serie)),upper(btrim(OLD.numero))) THEN RETURN NEW; END IF;
   DELETE FROM compra_documentos_unicos WHERE compra_id=OLD.id;
 END IF;
 INSERT INTO compra_documentos_unicos(empresa_id,proveedor_id,tipo_documento,serie,numero,compra_id)
 VALUES(NEW.empresa_id,NEW.proveedor_id,upper(btrim(NEW.tipo_documento)),upper(btrim(NEW.serie)),upper(btrim(NEW.numero)),NEW.id)
 ON CONFLICT(empresa_id,proveedor_id,tipo_documento,serie,numero)
 DO UPDATE SET compra_id=compra_documentos_unicos.compra_id
 RETURNING compra_id INTO document_owner;
 IF document_owner IS DISTINCT FROM NEW.id THEN
   RAISE EXCEPTION 'Ya existe una compra con el mismo proveedor, documento, serie y número.' USING ERRCODE='23505',CONSTRAINT='uq_compra_documento';
 END IF;
 RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS trg_compra_documento_unico ON compras;
CREATE TRIGGER trg_compra_documento_unico AFTER INSERT OR UPDATE OF empresa_id,proveedor_id,tipo_documento,serie,numero,anulada_at ON compras FOR EACH ROW EXECUTE FUNCTION proteger_documento_compra();


DELETE FROM compra_documentos_unicos d USING compras c WHERE c.id=d.compra_id AND c.anulada_at IS NOT NULL;
CREATE OR REPLACE FUNCTION preservar_compra_anulada() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Las compras se anulan; no se eliminan del historial.'; END IF;
 IF OLD.anulada_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Una compra anulada conserva su constancia original.'; END IF;
 IF NEW.anulada_at IS NOT NULL AND (NEW.anulada_por IS NULL OR length(btrim(coalesce(NEW.motivo_anulacion,'')))<5) THEN RAISE EXCEPTION 'Usuario y motivo de anulación obligatorios.'; END IF;
 RETURN NEW;
END $guard$;
DROP TRIGGER IF EXISTS compra_anulada_inmutable ON compras;
CREATE TRIGGER compra_anulada_inmutable BEFORE UPDATE OR DELETE ON compras FOR EACH ROW EXECUTE FUNCTION preservar_compra_anulada();
CREATE OR REPLACE FUNCTION preservar_detalle_compra_anulada() RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM compras WHERE id=OLD.compra_id AND anulada_at IS NOT NULL) THEN RAISE EXCEPTION 'El detalle de una compra anulada se conserva.'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $guard$;
DROP TRIGGER IF EXISTS detalle_compra_anulada_inmutable ON compra_detalles;
CREATE TRIGGER detalle_compra_anulada_inmutable BEFORE UPDATE OR DELETE ON compra_detalles FOR EACH ROW EXECUTE FUNCTION preservar_detalle_compra_anulada();
COMMIT;
