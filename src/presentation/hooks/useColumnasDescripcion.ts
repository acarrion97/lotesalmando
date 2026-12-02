import { Grid } from "antd";

/**
 * Columnas para `<Descriptions>` con bordes dentro de modales/fichas: 1 en
 * pantallas chicas (<=576px, el mismo umbral en que antd estrecha el ancho del
 * modal con el viewport) y 2 en el resto.
 *
 * Con `column={2}` fijo, en móvil cada celda queda tan angosta que antd corta
 * el texto letra por letra (cédula, fechas, montos). Devuelve además el `span`
 * que deben usar los ítems que ocupan el ancho completo, para que no queden
 * desalineados con el número de columnas.
 */
export function useColumnasDescripcion(): number {
  const screens = Grid.useBreakpoint();
  return screens.xs ? 1 : 2;
}
