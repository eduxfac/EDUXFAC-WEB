-- Preserve the ten integer digits of numeric(14,4) and extend unit costs to eight decimals.
-- Lot/movement costs and sale snapshots already use unrestricted numeric.
DO $$
DECLARE target record;
BEGIN
  FOR target IN
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema='public'
      AND ((table_name='compra_detalles' AND column_name='costo_unitario')
        OR (table_name='orden_compra_detalles' AND column_name='costo_referencia')
        OR (table_name='transferencia_detalles' AND column_name='costo_unitario'))
      AND numeric_scale < 8
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I TYPE numeric(18,8)',target.table_name,target.column_name);
  END LOOP;
END $$;
