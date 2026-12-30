import assert from "node:assert/strict";
import test from "node:test";

import {
  changeLabel,
  missingReports,
  openedLabel,
  parseReports,
  recommendation,
  reportTitle,
  totalLabel,
} from "../src/lib/issuerReports.ts";

const basic = { people: 40, views: "few", directions: "few", banner_taps: "unmeasured", top_merchants: [] };
const row = (metrics: object, level = "basic") => ({
  issuer_id: "i", month: "2027-01-01", level, generated_at: "2027-02-03T12:00:00Z", metrics, issuers: { name: "Ficticio" },
});

test("acepta un reporte básico y rechaza uno con otra forma", () => {
  assert.equal(parseReports([row(basic)])[0].metrics.people, 40);
  assert.throws(() => parseReports([row({ ...basic, views: "9 personas" })]));
});

test("un grupo pequeño y un dato sin medir no parecen un cero", () => {
  assert.equal(totalLabel("few"), "Menos de 10 personas");
  assert.equal(totalLabel("hidden"), "Oculto por privacidad");
  assert.equal(totalLabel("unmeasured"), "Aún no se mide");
  assert.equal(totalLabel(1240), "1.240");
});

test("compara con el mes anterior sólo si los dos valores existen", () => {
  assert.equal(changeLabel(118, 100), "+18% en el mes");
  assert.equal(changeLabel(90, 100), "-10% en el mes");
  for (const previous of [undefined, "few", 0] as const) assert.equal(changeLabel(118, previous), null);
  assert.equal(changeLabel("few", 100), null);
});

test("el porcentaje de apertura no delata un grupo pequeño", () => {
  assert.equal(openedLabel(138, 1150), "138 (12%)");
  assert.equal(openedLabel("few", 1150), "Menos de 10 personas");
  assert.equal(openedLabel("hidden", 12), "Oculto por privacidad");
});

test("recomienda un día sólo si uno supera al resto", () => {
  assert.match(recommendation([1, 2, 3, 4, 9, 5, 6]) ?? "", /El viernes/);
  assert.equal(recommendation([9, 2, 3, 4, 9, 5, 6]), null);
  assert.equal(recommendation(null), null);
});

test("avisa qué emisores con derecho a reporte no lo tienen", () => {
  const contract = (issuer_id: string, report_level: string) => ({
    issuer_id, issuers: { name: issuer_id }, commercial_plans: { report_level },
  });
  const contracts = [contract("a", "detailed"), contract("a", "basic"), contract("b", "basic"), contract("c", "none")];
  assert.deepEqual(missingReports(contracts, [{ issuer_id: "b" }]), ["a"]);
});

test("titula con el mes del reporte", () => {
  assert.match(reportTitle("2027-01-01"), /^Reporte de enero/);
});
