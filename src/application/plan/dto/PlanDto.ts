export interface PlanDto {
  id_plan: number;
  clave: string;
  nombre: string;
  descripcion: string | null;
  imagen_url: string | null;
  url_checkout: string | null;
  url_checkout_anual: string | null;
  /** Precio mensual en USD. NULL = no se muestra. */
  precio: number | null;
  /** Precio total anual en USD. NULL = no se muestra. */
  precio_anual: number | null;
  /** Descuento % de la modalidad mensual (1..100). NULL = sin descuento. */
  descuento_mensual_pct: number | null;
  descuento_mensual_desde: string | null;
  descuento_mensual_hasta: string | null;
  /** Enlace de descuento de Hotmart mensual (solo mientras el descuento esta vigente). */
  url_descuento_mensual: string | null;
  /** Descuento % de la modalidad anual (1..100). NULL = sin descuento. */
  descuento_anual_pct: number | null;
  descuento_anual_desde: string | null;
  descuento_anual_hasta: string | null;
  /** Enlace de descuento de Hotmart anual (solo mientras el descuento esta vigente). */
  url_descuento_anual: string | null;
  orden: number;
  activo: boolean;
  /**
   * Plan "unico": solo se vende por su pagina de registro /registro/<clave>
   * (pago directo) y no aparece en la lista de /registro/planes.
   */
  es_unico: boolean;
  /** Limites por plan. NULL = sin limite. */
  max_proyectos: number | null;
  max_lotes_por_proyecto: number | null;
  max_usuarios: number | null;
}
