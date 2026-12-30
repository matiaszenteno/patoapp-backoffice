import assert from "node:assert/strict";
import test from "node:test";

import {
  chileToday,
  contractErrorMessage,
  contractFormValues,
  contractPayload,
  contractSchema,
  contractState,
  creditSchema,
  priceLabel,
} from "../src/lib/commercialContracts.ts";

const TODAY = "2027-03-10";
const values = { ...contractFormValues(null, TODAY), plan_id: "plus", party_id: "m1" };

test("la vigencia incluye el primer y el último día", () => {
  const state = (starts_on: string, ends_on: string | null) =>
    contractState({ status: "active", starts_on, ends_on }, TODAY);
  assert.equal(state(TODAY, TODAY), "current");
  assert.equal(state("2027-01-01", null), "current");
  assert.equal(state("2027-03-11", null), "scheduled");
  assert.equal(state("2027-01-01", "2027-03-09"), "ended");
});

test("un borrador o cancelado no depende de las fechas", () => {
  assert.equal(contractState({ status: "draft", starts_on: "2020-01-01", ends_on: null }, TODAY), "draft");
  assert.equal(contractState({ status: "cancelled", starts_on: TODAY, ends_on: null }, TODAY), "cancelled");
});

test("el día se calcula en Chile, no en UTC", () => {
  assert.equal(chileToday(new Date("2027-03-11T01:00:00Z")), "2027-03-10");
});

test("precio vacío es por definir y 0 es piloto", () => {
  assert.equal(contractPayload(values, "merchant").monthly_price_clp, null);
  assert.equal(contractPayload({ ...values, monthly_price_clp: "0" }, "merchant").monthly_price_clp, 0);
  assert.equal(priceLabel(null), "Precio por definir");
  assert.equal(priceLabel(0), "Piloto sin costo");
});

test("el titular va en la columna de su tipo", () => {
  const merchant = contractPayload(values, "merchant");
  assert.deepEqual([merchant.merchant_id, merchant.issuer_id], ["m1", null]);
  const issuer = contractPayload(values, "issuer");
  assert.deepEqual([issuer.merchant_id, issuer.issuer_id], [null, "m1"]);
});

test("rechaza fechas invertidas, colores y precios inválidos", () => {
  assert.equal(contractSchema.safeParse(values).success, true);
  for (const bad of [
    { ends_on: "2027-03-09" },
    { brand_color: "rojo" },
    { monthly_price_clp: "10.5" },
    { plan_id: "" },
    { party_id: "" },
  ]) {
    assert.equal(contractSchema.safeParse({ ...values, ...bad }).success, false, JSON.stringify(bad));
  }
});

test("explica el cruce de contratos", () => {
  assert.match(contractErrorMessage({ code: "23P01", message: "conflicting key" }), /Ya hay un contrato activo/);
  assert.equal(contractErrorMessage({ message: "otro error" }), "otro error");
});

test("los créditos aceptan correcciones negativas, pero no 0", () => {
  const entry = { issuer_id: "i1", credits: "-2", amount_clp: "", note: "" };
  assert.equal(creditSchema.safeParse(entry).success, true);
  assert.equal(creditSchema.safeParse({ ...entry, credits: "0" }).success, false);
  assert.equal(creditSchema.safeParse({ ...entry, credits: "1.5" }).success, false);
});
