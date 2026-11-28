-- =============================================
-- 055: ENLACE DE DESCUENTO DE HOTMART EN PLANES
-- Ejecutar en Supabase SQL Editor (igual que las demas migraciones).
-- Idempotente: se puede ejecutar mas de una vez.
-- Depende de 054 (descuentos en planes).
--
-- En lugar de un codigo de cupon (?coupon=CODIGO), el superadmin pega el
-- ENLACE DE DESCUENTO completo que genera Hotmart por modalidad:
--     https://pay.hotmart.com/XXXX?off=YYYY
--
-- Mientras el descuento este vigente (porcentaje + rango de fechas) se usa
-- ese enlace para pagar; cuando vence, el link vuelve al de lista y el
-- precio mostrado tambien.
--
-- Se reemplazan las columnas de cupon que agrego la 054: quedan vacias en
-- todas las bases (nadie llego a configurarlas).
-- =============================================

ALTER TABLE public.plan
  ADD COLUMN IF NOT EXISTS url_descuento_mensual TEXT,
  ADD COLUMN IF NOT EXISTS url_descuento_anual TEXT;

ALTER TABLE public.plan DROP COLUMN IF EXISTS cupon_mensual;
ALTER TABLE public.plan DROP COLUMN IF EXISTS cupon_anual;

COMMENT ON COLUMN public.plan.url_descuento_mensual IS
  'Enlace de descuento de Hotmart para la modalidad mensual. Se usa mientras el descuento este vigente; NULL = se usa el enlace de pago normal.';
COMMENT ON COLUMN public.plan.url_descuento_anual IS
  'Enlace de descuento de Hotmart para la modalidad anual. Se usa mientras el descuento este vigente; NULL = se usa el enlace de pago anual normal.';
