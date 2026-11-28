-- =============================================
-- 054: DESCUENTOS EN PLANES
-- Ejecutar en Supabase SQL Editor (igual que las demas migraciones).
-- Idempotente: se puede ejecutar mas de una vez.
--
-- El superadmin puede poner un descuento PORCENTUAL por plan, por separado
-- para la modalidad mensual y para la anual, con su rango de vigencia
-- (desde/hasta) y el codigo de cupon de Hotmart que se agrega al link de
-- pago (?coupon=CODIGO) mientras el descuento este vigente.
--
-- NULL = sin descuento. Las columnas nuevas quedan vacias: no se toca ningun
-- plan existente.
--
-- VIGENCIA: en la app el descuento se evalua contra el reloj del navegador
-- (desde <= ahora <= hasta, con las fechas guardadas en UTC). Una fecha vacia
-- significa "sin limite" por ese lado: desde vacio = desde ya, hasta vacio =
-- hasta que el superadmin lo cambie.
-- =============================================

ALTER TABLE public.plan
  ADD COLUMN IF NOT EXISTS descuento_mensual_pct   NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS descuento_mensual_desde TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS descuento_mensual_hasta TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cupon_mensual           VARCHAR(120),
  ADD COLUMN IF NOT EXISTS descuento_anual_pct     NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS descuento_anual_desde   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS descuento_anual_hasta   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cupon_anual             VARCHAR(120);

-- El porcentaje es un descuento (1..100); vacio = sin descuento.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'plan_descuento_mensual_pct_rango'
  ) THEN
    ALTER TABLE public.plan ADD CONSTRAINT plan_descuento_mensual_pct_rango
      CHECK (
        descuento_mensual_pct IS NULL
        OR (descuento_mensual_pct > 0 AND descuento_mensual_pct <= 100)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'plan_descuento_anual_pct_rango'
  ) THEN
    ALTER TABLE public.plan ADD CONSTRAINT plan_descuento_anual_pct_rango
      CHECK (
        descuento_anual_pct IS NULL
        OR (descuento_anual_pct > 0 AND descuento_anual_pct <= 100)
      );
  END IF;
END $$;

COMMENT ON COLUMN public.plan.descuento_mensual_pct IS
  'Porcentaje de descuento de la modalidad mensual (1..100). NULL = sin descuento.';
COMMENT ON COLUMN public.plan.descuento_mensual_hasta IS
  'Fin de vigencia del descuento mensual. NULL = sin fecha limite.';
COMMENT ON COLUMN public.plan.cupon_mensual IS
  'Codigo de cupon de Hotmart que se agrega al link de pago mensual (?coupon=...) mientras el descuento este vigente.';
COMMENT ON COLUMN public.plan.descuento_anual_pct IS
  'Porcentaje de descuento de la modalidad anual (1..100). NULL = sin descuento.';
COMMENT ON COLUMN public.plan.cupon_anual IS
  'Codigo de cupon de Hotmart que se agrega al link de pago anual (?coupon=...) mientras el descuento este vigente.';
