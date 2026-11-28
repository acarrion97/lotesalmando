/**
 * Plan de pago de la plataforma (tabla `plan`).
 * `clave` es el identificador estable que se guarda en `empresa.plan`
 * ('basico' | 'inicial' | 'avanzado' | los que se agreguen).
 */
export interface Plan {
  id_plan: number;
  clave: string;
  nombre: string;
  descripcion: string | null;
  /** URL publica de la imagen del plan (storage `planes`), si tiene. */
  imagen_url: string | null;
  /** Link de checkout de Hotmart. */
  url_checkout: string | null;
  url_checkout_anual: string | null;
  /** Precio mensual en USD. NULL = no se muestra en la pagina de planes. */
  precio: number | null;
  /** Precio total anual en USD. NULL = no se muestra en la modalidad anual. */
  precio_anual: number | null;
  /** Descuento % de la modalidad mensual (1..100). NULL = sin descuento. */
  descuento_mensual_pct: number | null;
  /** Inicio de vigencia del descuento mensual (ISO UTC). NULL = sin limite. */
  descuento_mensual_desde: string | null;
  /** Fin de vigencia del descuento mensual (ISO UTC, fin de dia). NULL = sin limite. */
  descuento_mensual_hasta: string | null;
  /** Enlace de descuento de Hotmart (mensual), usado mientras el descuento este vigente. */
  url_descuento_mensual: string | null;
  /** Descuento % de la modalidad anual (1..100). NULL = sin descuento. */
  descuento_anual_pct: number | null;
  /** Inicio de vigencia del descuento anual (ISO UTC). NULL = sin limite. */
  descuento_anual_desde: string | null;
  /** Fin de vigencia del descuento anual (ISO UTC, fin de dia). NULL = sin limite. */
  descuento_anual_hasta: string | null;
  /** Enlace de descuento de Hotmart (anual), usado mientras el descuento este vigente. */
  url_descuento_anual: string | null;
  /** Position de presentacion (menor = primero). */
  orden: number;
  /** Los inactivos no se muestran en la pagina publica de eleccion. */
  activo: boolean;
  /**
   * Plan "unico": se vende por su propia pagina de registro
   * (/registro/<clave>, p. ej. /registro/agente) con pago directo, y NO se
   * lista en /registro/planes. Cualquier plan con true sigue esta logica.
   */
  es_unico: boolean;
  /** Limites por plan. NULL = sin limite. */
  max_proyectos: number | null;
  max_lotes_por_proyecto: number | null;
  max_usuarios: number | null;
}
