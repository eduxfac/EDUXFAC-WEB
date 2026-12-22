BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE gastos_mensuales ADD COLUMN IF NOT EXISTS posicion integer CHECK(posicion>0 AND posicion<=10000);
CREATE TEMP TABLE gastos_fijos_resguardo ON COMMIT DROP AS SELECT id,to_jsonb(g)-'posicion' original FROM gastos_mensuales g;
ALTER TABLE gastos_mensuales DROP CONSTRAINT IF EXISTS gastos_mensuales_monto_check;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='gastos_mensuales'::regclass AND conname='gastos_fijos_monto_valido') THEN
  ALTER TABLE gastos_mensuales ADD CONSTRAINT gastos_fijos_monto_valido CHECK(monto>=0 AND monto<=999999999.99 AND (monto>0 OR posicion IS NOT NULL));
 END IF;
END $$;
-- Preserve original amounts, payment status, dates, IDs and history. Only assign
-- a stable position to the pre-existing active expenses during this migration.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM eduxfac_migraciones WHERE nombre='gastos_fijos_20261221') THEN
  WITH normalized AS (
   SELECT g.*,translate(upper(concepto),'ÁÉÍÓÚÜÑ','AEIOUUN') label,
    row_number() OVER(PARTITION BY empresa_id,sucursal_id,mes,(upper(concepto) LIKE '%PERSONAL%') ORDER BY created_at,id) person_order
   FROM gastos_mensuales g WHERE anulado_at IS NULL AND posicion IS NULL
  ), preferred AS (
   SELECT *,CASE WHEN label LIKE '%ALQUILER%' THEN 1
    WHEN label LIKE '%PERSONAL%' AND person_order<=4 THEN person_order::int+1
    WHEN label LIKE '%QUIMIC%' THEN 6 WHEN label LIKE '%LUZ%' THEN 7
    WHEN label LIKE '%INTERNET%' THEN 8 WHEN label LIKE '%AGUA%' THEN 9 END slot
   FROM normalized
  ), ranked AS (
   SELECT *,row_number() OVER(PARTITION BY empresa_id,sucursal_id,mes,slot ORDER BY created_at,id) duplicate_slot FROM preferred
  ), fixed AS (
   SELECT id,slot posicion FROM ranked WHERE slot IS NOT NULL AND duplicate_slot=1
   UNION ALL
   SELECT id,9+row_number() OVER(PARTITION BY empresa_id,sucursal_id,mes ORDER BY created_at,id)::int FROM ranked WHERE slot IS NULL OR duplicate_slot>1
  ) UPDATE gastos_mensuales g SET posicion=f.posicion FROM fixed f WHERE g.id=f.id;
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS gastos_fijos_mes_unico ON gastos_mensuales(empresa_id,sucursal_id,mes,posicion) WHERE posicion IS NOT NULL AND anulado_at IS NULL;
CREATE INDEX IF NOT EXISTS gastos_fijos_ultimo ON gastos_mensuales(empresa_id,sucursal_id,posicion,mes DESC) WHERE posicion IS NOT NULL AND anulado_at IS NULL;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM gastos_mensuales g FULL JOIN gastos_fijos_resguardo r ON r.id=g.id WHERE g.id IS NULL OR r.id IS NULL OR (to_jsonb(g)-'posicion') IS DISTINCT FROM r.original) THEN
  RAISE EXCEPTION 'La migración no puede cambiar importes, pagos o historial de gastos.';
 END IF;
END $$;
INSERT INTO eduxfac_migraciones(nombre) VALUES('gastos_fijos_20261221') ON CONFLICT DO NOTHING;
COMMIT;
