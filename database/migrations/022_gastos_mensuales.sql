BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE IF NOT EXISTS gastos_mensuales (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 empresa_id uuid NOT NULL REFERENCES empresas(id),
 sucursal_id uuid NOT NULL REFERENCES sucursales(id),
 mes date NOT NULL CHECK (extract(day from mes)=1),
 concepto varchar(120) NOT NULL CHECK (length(btrim(concepto))>0),
 monto numeric(14,2) NOT NULL CHECK (monto>0 AND monto<=999999999.99),
 pagado boolean NOT NULL DEFAULT false,
 fecha_pago date,
 observaciones varchar(500) NOT NULL DEFAULT '',
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 creado_por uuid NOT NULL REFERENCES usuarios(id),
 actualizado_por uuid NOT NULL REFERENCES usuarios(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 anulado_at timestamptz,
 CHECK ((pagado AND fecha_pago IS NOT NULL) OR (NOT pagado AND fecha_pago IS NULL))
);
CREATE INDEX IF NOT EXISTS gastos_mensuales_periodo ON gastos_mensuales(empresa_id,sucursal_id,mes) WHERE anulado_at IS NULL;
CREATE OR REPLACE FUNCTION validar_sucursal_gasto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM sucursales WHERE id=NEW.sucursal_id AND empresa_id=NEW.empresa_id)
 OR NOT EXISTS(SELECT 1 FROM usuarios WHERE id=NEW.creado_por AND empresa_id=NEW.empresa_id)
 OR NOT EXISTS(SELECT 1 FROM usuarios WHERE id=NEW.actualizado_por AND empresa_id=NEW.empresa_id) THEN
  RAISE EXCEPTION 'Empresa, sucursal o usuario de gasto no coinciden.' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND (NEW.empresa_id<>OLD.empresa_id OR NEW.sucursal_id<>OLD.sucursal_id OR NEW.creado_por<>OLD.creado_por) THEN
  RAISE EXCEPTION 'No se puede cambiar la empresa o sucursal del gasto.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS gasto_sucursal_valida ON gastos_mensuales;
CREATE TRIGGER gasto_sucursal_valida BEFORE INSERT OR UPDATE ON gastos_mensuales FOR EACH ROW EXECUTE FUNCTION validar_sucursal_gasto();
-- Existing global RLS installations retain the same separated runtime roles.
-- No grants are made to auth/service roles or PUBLIC.
DO $rls$
DECLARE item record; tenant_role text; table_owner text;
BEGIN
 IF (SELECT relrowsecurity FROM pg_class WHERE oid='ajustes_inventario'::regclass) THEN
  SELECT pg_get_userbyid(relowner) INTO table_owner FROM pg_class WHERE oid='ajustes_inventario'::regclass;
  ALTER TABLE gastos_mensuales ENABLE ROW LEVEL SECURITY;
  ALTER TABLE gastos_mensuales FORCE ROW LEVEL SECURITY;
  REVOKE ALL ON gastos_mensuales FROM PUBLIC;
  FOR item IN SELECT polname,polroles FROM pg_policy WHERE polrelid='ajustes_inventario'::regclass AND polname IN ('f10_migrator','f10_backup','f10_tenant') LOOP
   IF cardinality(item.polroles)<>1 OR item.polroles[1]=0 THEN RAISE EXCEPTION 'Expense RLS requires separated roles'; END IF;
   SELECT rolname INTO tenant_role FROM pg_roles WHERE oid=item.polroles[1];
   EXECUTE format('DROP POLICY IF EXISTS %I ON gastos_mensuales',item.polname);
   IF item.polname='f10_backup' THEN
    EXECUTE format('CREATE POLICY f10_backup ON gastos_mensuales FOR SELECT TO %I USING (true)',tenant_role);
    EXECUTE format('GRANT SELECT ON gastos_mensuales TO %I',tenant_role);
   ELSIF item.polname='f10_migrator' THEN
    EXECUTE format('CREATE POLICY f10_migrator ON gastos_mensuales FOR ALL TO %I USING (true) WITH CHECK (true)',tenant_role);
   ELSE
    EXECUTE format($policy$CREATE POLICY f10_tenant ON gastos_mensuales FOR ALL TO %I
     USING (empresa_id=nullif(current_setting('app.empresa_id',true),'')::uuid AND sucursal_id=ANY(string_to_array(coalesce(current_setting('app.sucursal_ids',true),''),',')::uuid[]))
     WITH CHECK (empresa_id=nullif(current_setting('app.empresa_id',true),'')::uuid AND sucursal_id=ANY(string_to_array(coalesce(current_setting('app.sucursal_ids',true),''),',')::uuid[]))$policy$,tenant_role);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON gastos_mensuales TO %I',tenant_role);
   END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_policy WHERE polrelid='gastos_mensuales'::regclass AND polname IN ('f10_migrator','f10_backup','f10_tenant'))<>3 THEN
   RAISE EXCEPTION 'Missing expense RLS role profiles';
  END IF;
  EXECUTE format('ALTER TABLE gastos_mensuales OWNER TO %I',table_owner);
 END IF;
END $rls$;
INSERT INTO eduxfac_migraciones(nombre) VALUES('gastos_mensuales_20261221') ON CONFLICT DO NOTHING;
COMMIT;
