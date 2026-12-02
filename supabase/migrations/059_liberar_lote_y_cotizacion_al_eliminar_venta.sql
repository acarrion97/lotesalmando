-- =============================================
-- Lotes al Mando - Eliminar ventas: liberar lote y cotizacion (sin tocar clientes)
-- =============================================
-- Reemplaza la funcion eliminar_venta_en_cascada (migracion 058) para que,
-- ademas de borrar contrato, cuotas, pagos, recibos y comprobantes, deje el
-- inventario coherente:
--
--   * LOTE: si estaba 'vendido' y NO queda ninguna otra venta para ese lote,
--     vuelve a 'disponible' y se registra el cambio en `inventario`.
--     Con ventas DUPLICADAS sobre el mismo lote no se libera: el lote sigue
--     'vendido' hasta que se elimine la ultima venta que lo compra.
--   * COTIZACION: si estaba 'aceptada', vuelve a 'borrador' para poder
--     editarse y volver a aceptarse. El trigger diferido
--     trg_cotizador_aceptada_requiere_venta (migracion 012) sigue cumplido:
--     al commit ninguna cotizacion queda 'aceptada' sin venta.
--   * CLIENTE: NO se toca. Borrar una venta conserva al cliente y su historial
--     (distinto de la eliminacion en cascada de clientes, migracion 049).
--
-- El motivo sigue siendo OBLIGATORIO (5..1000 caracteres) y la eliminacion
-- queda auditada en ventas_eliminaciones con el conteo de lo borrado y las
-- dos novedades (lote_liberado / cotizacion_reabierta) en `detalle`.
--
-- Idempotente: se puede re-ejecutar sin efecto secundario. Aplicar sobre la
-- migracion 058.
-- =============================================

CREATE OR REPLACE FUNCTION public.eliminar_venta_en_cascada(
  p_id_venta INTEGER,
  p_motivo TEXT,
  p_id_usuario INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_empresa INTEGER;
  v_usuario_sesion INTEGER;
  v_venta public.ventas%ROWTYPE;
  v_contratos INTEGER[] := ARRAY[]::INTEGER[];
  v_documentos TEXT[] := ARRAY[]::TEXT[];
  v_comprobantes TEXT[] := ARRAY[]::TEXT[];
  v_detalle JSONB;
  v_id_eliminacion BIGINT;
  v_recibos INTEGER;
  v_pagos INTEGER;
  v_estado_lote VARCHAR(50);
  v_lote_liberado BOOLEAN := FALSE;
  v_cotizacion_reabierta BOOLEAN := FALSE;
BEGIN
  v_empresa := public.current_empresa_id();
  IF auth.uid() IS NULL OR v_empresa IS NULL THEN
    RAISE EXCEPTION 'No se pudo identificar la empresa del usuario';
  END IF;
  IF NOT public.usuario_tiene_permiso('eliminar_ventas') THEN
    RAISE EXCEPTION 'No tiene permiso para eliminar ventas';
  END IF;
  IF p_motivo IS NULL OR length(btrim(p_motivo)) < 5 OR length(btrim(p_motivo)) > 1000 THEN
    RAISE EXCEPTION 'Indique el motivo de la eliminacion (entre 5 y 1000 caracteres)';
  END IF;

  SELECT u.id_usuario
    INTO v_usuario_sesion
    FROM public.usuario u
   WHERE lower(u.email) = lower(auth.email())
     AND u.id_empresa = v_empresa
   LIMIT 1;

  IF p_id_usuario IS NULL OR p_id_usuario IS DISTINCT FROM v_usuario_sesion THEN
    RAISE EXCEPTION 'El usuario que realiza la eliminacion no coincide con la sesion';
  END IF;

  SELECT v.*
    INTO v_venta
    FROM public.ventas v
   WHERE v.id_venta = p_id_venta
     AND public.venta_empresa_id(v.id_venta) = v_empresa
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La venta no existe en la empresa activa o ya fue eliminada';
  END IF;

  -- Contrato(s) de la venta (hoy a lo sumo uno) y sus documentos adjuntos.
  SELECT coalesce(array_agg(ct.id_contrato), ARRAY[]::INTEGER[])
    INTO v_contratos
    FROM public.contratos ct
   WHERE ct.id_venta = v_venta.id_venta;

  SELECT coalesce(array_agg(DISTINCT ct.documento_url) FILTER (WHERE ct.documento_url IS NOT NULL), ARRAY[]::TEXT[])
    INTO v_documentos
    FROM public.contratos ct
   WHERE ct.id_venta = v_venta.id_venta;

  SELECT coalesce(array_agg(DISTINCT cp.archivo_url), ARRAY[]::TEXT[])
    INTO v_comprobantes
    FROM public.comprobantes cp
    JOIN public.cobranzas co ON co.id_cobranza = cp.id_cobranza
   WHERE co.id_contrato = ANY (v_contratos);

  SELECT count(*)
    INTO v_recibos
    FROM public.recibos re
    JOIN public.cobranzas co ON co.id_cobranza = re.id_cobranza
   WHERE co.id_contrato = ANY (v_contratos);

  SELECT count(*)
    INTO v_pagos
    FROM public.pagos pa
    JOIN public.cobranzas co ON co.id_cobranza = pa.id_cobranza
   WHERE co.id_contrato = ANY (v_contratos);

  -- Liberacion del lote: solo si no queda OTRA venta que lo compre.
  -- Con duplicados (dos ventas sobre el mismo lote) el lote sigue 'vendido'.
  SELECT l.estado
    INTO v_estado_lote
    FROM public.lotes l
   WHERE l.id_lote = v_venta.id_lote
   FOR UPDATE;

  IF FOUND
     AND v_estado_lote = 'vendido'
     AND NOT EXISTS (
       SELECT 1
         FROM public.ventas otra
        WHERE otra.id_lote = v_venta.id_lote
          AND otra.id_venta <> v_venta.id_venta
     ) THEN
    UPDATE public.lotes SET estado = 'disponible' WHERE id_lote = v_venta.id_lote;

    INSERT INTO public.inventario (id_lote, id_usuario, estado_anterior, estado_nuevo)
    VALUES (v_venta.id_lote, v_usuario_sesion, 'vendido', 'disponible');

    v_lote_liberado := TRUE;
  END IF;

  -- Reapertura de la cotizacion: vuelve a borrador para poder editarse y
  -- volver a aceptarse. Nunca se toca la fila `cliente`.
  IF v_venta.id_cotizacion IS NOT NULL THEN
    UPDATE public.cotizador
       SET estado = 'borrador'
     WHERE id_cotizacion = v_venta.id_cotizacion
       AND estado = 'aceptada';
    v_cotizacion_reabierta := FOUND;
  END IF;

  SELECT jsonb_build_object(
    'contratos', coalesce(array_length(v_contratos, 1), 0),
    'cuotas', (SELECT count(*) FROM public.cobranzas WHERE id_contrato = ANY (v_contratos)),
    'pagos', v_pagos,
    'recibos', v_recibos,
    'comprobantes', (
      SELECT count(*)
        FROM public.comprobantes cp
        JOIN public.cobranzas co ON co.id_cobranza = cp.id_cobranza
       WHERE co.id_contrato = ANY (v_contratos)
    ),
    'lote_liberado', v_lote_liberado,
    'cotizacion_reabierta', v_cotizacion_reabierta
  )
    INTO v_detalle;

  INSERT INTO public.ventas_eliminaciones
    (id_venta, id_empresa, id_usuario, venta_datos, motivo, detalle, archivos_storage)
  VALUES
    (v_venta.id_venta, v_empresa, v_usuario_sesion, to_jsonb(v_venta), btrim(p_motivo),
     v_detalle, jsonb_build_object('contratos', to_jsonb(v_documentos), 'comprobantes', to_jsonb(v_comprobantes)))
  RETURNING id_eliminacion INTO v_id_eliminacion;

  -- Orden por FK RESTRICT. cobranzas cae por CASCADE al borrar el contrato
  -- (junto con aviso_cuota); comprobantes se quitan explicitamente.
  DELETE FROM public.comprobantes cp
   USING public.cobranzas co
   WHERE cp.id_cobranza = co.id_cobranza
     AND co.id_contrato = ANY (v_contratos);

  DELETE FROM public.recibos re
   USING public.cobranzas co
   WHERE re.id_cobranza = co.id_cobranza
     AND co.id_contrato = ANY (v_contratos);

  INSERT INTO public.pagos_eliminaciones
    (id_pago, id_cobranza, monto_pagado, fecha_pago, forma_pago, motivo, id_usuario)
  SELECT pa.id_pago, pa.id_cobranza, pa.monto_pagado, pa.fecha_pago, pa.forma_pago,
         btrim(p_motivo), v_usuario_sesion
    FROM public.pagos pa
    JOIN public.cobranzas co ON co.id_cobranza = pa.id_cobranza
   WHERE co.id_contrato = ANY (v_contratos);

  DELETE FROM public.pagos pa
   USING public.cobranzas co
   WHERE pa.id_cobranza = co.id_cobranza
     AND co.id_contrato = ANY (v_contratos);

  DELETE FROM public.contratos WHERE id_contrato = ANY (v_contratos);

  DELETE FROM public.ventas WHERE id_venta = v_venta.id_venta;

  RETURN jsonb_build_object(
    'id_venta', v_venta.id_venta,
    'id_eliminacion', v_id_eliminacion,
    'documentos_contrato', to_jsonb(v_documentos),
    'comprobantes', to_jsonb(v_comprobantes),
    'detalle', v_detalle
  );
END;
$$;

COMMENT ON FUNCTION public.eliminar_venta_en_cascada(INTEGER, TEXT, INTEGER) IS
  'Elimina una venta en cascada (contrato, cuotas, pagos, recibos, comprobantes), libera el lote si no queda otra venta, reabre la cotizacion a borrador, conserva el cliente, exige motivo y permiso eliminar_ventas.';
