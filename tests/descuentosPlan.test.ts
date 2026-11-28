import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  agregarCupon,
  calcularDescuento,
  descuentoVigente,
  precioConDescuento,
} from "../src/domain/plan/services/descuentosPlan.ts";

const config = (sobre: Partial<Parameters<typeof descuentoVigente>[0]>) => ({
  pct: null,
  desde: null,
  hasta: null,
  cupon: null,
  ...sobre,
});

describe("descuentoVigente", () => {
  it("sin porcentaje no hay descuento", () => {
    assert.equal(descuentoVigente(config({})), false);
    assert.equal(descuentoVigente(config({ pct: 0 })), false);
    assert.equal(descuentoVigente(config({ pct: -10 })), false);
    assert.equal(descuentoVigente(config({ pct: 150 })), false);
  });

  it("sin fechas esta vigente todo el tiempo", () => {
    assert.equal(descuentoVigente(config({ pct: 20 })), true);
  });

  it("respeta el rango desde/hasta (inclusive)", () => {
    const d = config({
      pct: 20,
      desde: "2026-12-01T00:00:00.000Z",
      hasta: "2026-12-31T23:59:59.999Z",
    });
    assert.equal(descuentoVigente(d, new Date("2026-11-30T23:59:59Z")), false);
    assert.equal(descuentoVigente(d, new Date("2026-12-01T00:00:00Z")), true);
    assert.equal(descuentoVigente(d, new Date("2026-12-31T23:59:59Z")), true);
    assert.equal(descuentoVigente(d, new Date("2027-01-01T00:00:00Z")), false);
  });

  it("solo la fecha final deja el descuento apagado despues del vencimiento", () => {
    const d = config({ pct: 30, hasta: "2026-12-31T23:59:59.999Z" });
    assert.equal(descuentoVigente(d, new Date("2026-12-15T12:00:00Z")), true);
    assert.equal(descuentoVigente(d, new Date("2027-02-01T12:00:00Z")), false);
  });
});

describe("precioConDescuento", () => {
  it("aplica el porcentaje con dos decimales", () => {
    assert.equal(precioConDescuento(53, 20), 42.4);
    assert.equal(precioConDescuento(129, 15), 109.65);
    assert.equal(precioConDescuento(89.99, 10), 80.99);
    assert.equal(precioConDescuento(100, 100), 0);
  });
});

describe("calcularDescuento", () => {
  it("devuelve null sin precio o sin vigencia", () => {
    assert.equal(calcularDescuento(config({ pct: 20 }), null), null);
    assert.equal(
      calcularDescuento(config({ pct: 20, hasta: "2020-01-01T00:00:00Z" }), 53),
      null,
    );
  });

  it("calcula precio final, cupon y fecha", () => {
    const d = calcularDescuento(config({ pct: 25, cupon: "PROMO25" }), 100);
    assert.deepEqual(d, {
      pct: 25,
      original: 100,
      final: 75,
      hasta: null,
      cupon: "PROMO25",
    });
  });
});

describe("agregarCupon", () => {
  it("agrega coupon a un link sin query", () => {
    assert.equal(
      agregarCupon("https://pay.hotmart.com/F108034424Q?off=4f5ovlpp", "PROMO20"),
      "https://pay.hotmart.com/F108034424Q?off=4f5ovlpp&coupon=PROMO20",
    );
  });

  it("no pisa un coupon que la URL ya trae", () => {
    const url = "https://pay.hotmart.com/ABC?coupon=OTRO";
    assert.equal(agregarCupon(url, "PROMO20"), url);
  });

  it("con cupon vacio la URL queda igual", () => {
    assert.equal(agregarCupon("https://pay.hotmart.com/ABC", null), "https://pay.hotmart.com/ABC");
    assert.equal(agregarCupon("https://pay.hotmart.com/ABC", "  "), "https://pay.hotmart.com/ABC");
  });

  it("codifica codigos con caracteres especiales", () => {
    assert.equal(
      agregarCupon("https://pay.hotmart.com/ABC", "PROMO 20%"),
      "https://pay.hotmart.com/ABC?coupon=PROMO+20%25",
    );
  });
});
