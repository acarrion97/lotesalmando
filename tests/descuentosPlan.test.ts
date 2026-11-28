import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calcularDescuento,
  descuentoVigente,
  precioConDescuento,
  resolverUrlCheckout,
} from "../src/domain/plan/services/descuentosPlan.ts";

const config = (sobre: Partial<Parameters<typeof descuentoVigente>[0]>) => ({
  pct: null,
  desde: null,
  hasta: null,
  url: null,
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
    assert.equal(calcularDescuento(config({ pct: 20, hasta: "2020-01-01T00:00:00Z" }), 53), null);
  });

  it("calcula precio final, enlace de descuento y fecha", () => {
    const d = calcularDescuento(
      config({ pct: 25, url: "https://pay.hotmart.com/ABC?off=XYZ" }),
      100,
    );
    assert.deepEqual(d, {
      pct: 25,
      original: 100,
      final: 75,
      hasta: null,
      url: "https://pay.hotmart.com/ABC?off=XYZ",
    });
  });
});

describe("resolverUrlCheckout", () => {
  const base = "https://pay.hotmart.com/ABC?off=normal";

  it("usa el enlace de descuento mientras el descuento esta vigente", () => {
    const descuento = calcularDescuento(
      config({ pct: 20, url: "https://pay.hotmart.com/ABC?off=descuento" }),
      100,
      new Date("2026-12-15T12:00:00Z"),
    );
    assert.equal(resolverUrlCheckout(base, descuento), "https://pay.hotmart.com/ABC?off=descuento");
  });

  it("vuelve al enlace normal cuando el descuento vencio", () => {
    const descuento = calcularDescuento(
      config({
        pct: 20,
        url: "https://pay.hotmart.com/ABC?off=descuento",
        hasta: "2026-11-30T23:59:59.999Z",
      }),
      100,
      new Date("2026-12-15T12:00:00Z"),
    );
    assert.equal(descuento, null);
    assert.equal(resolverUrlCheckout(base, descuento), base);
  });

  it("si el descuento no trae enlace propio, usa el normal", () => {
    const descuento = calcularDescuento(config({ pct: 20 }), 100);
    assert.equal(resolverUrlCheckout(base, descuento), base);
    assert.equal(resolverUrlCheckout(base, null), base);
  });

  it("sin ninguno de los dos no hay link de pago", () => {
    assert.equal(resolverUrlCheckout(null, null), null);
    assert.equal(resolverUrlCheckout("", null), null);
    assert.equal(resolverUrlCheckout("   ", null), null);
  });

  it("recorta espacios alrededor del enlace guardado", () => {
    const descuento = calcularDescuento(
      config({ pct: 20, url: "  https://pay.hotmart.com/ABC?off=X  " }),
      100,
    );
    assert.equal(resolverUrlCheckout(base, descuento), "https://pay.hotmart.com/ABC?off=X");
  });
});
