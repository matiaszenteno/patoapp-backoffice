import assert from "node:assert/strict";
import test from "node:test";

import {
  describeRunError,
  scraperRunStatusLabel,
  summarizeIssuerRuns,
  type ScraperRunRow,
} from "../src/lib/scraperRuns.ts";

const NOW = new Date("2026-12-17T12:00:00Z");

function run(overrides: Partial<ScraperRunRow>): ScraperRunRow {
  return {
    issuer_slug: "entel",
    status: "succeeded",
    started_at: "2026-12-15T00:00:00Z",
    finished_at: "2026-12-15T00:10:00Z",
    items_found: 100,
    items_inserted: 4,
    items_needs_review: 1,
    items_failed: 0,
    items_expired: 2,
    error: null,
    ...overrides,
  };
}

test("la última corrida es la más reciente aunque lleguen desordenadas", () => {
  const summary = summarizeIssuerRuns(
    [run({ started_at: "2026-12-11T00:00:00Z" }), run({ started_at: "2026-12-15T00:00:00Z", status: "failed" })],
    "2026-12-11T00:00:00Z",
    NOW,
  );
  assert.equal(summary.lastRun?.started_at, "2026-12-15T00:00:00Z");
  assert.equal(summary.lastRun?.status, "failed");
});

test("una última corrida exitosa no oculta que el emisor lleva días sin actualizarse", () => {
  const summary = summarizeIssuerRuns(
    [run({ started_at: "2026-12-01T00:00:00Z" })],
    "2026-12-01T00:00:00Z",
    NOW,
  );
  assert.equal(summary.lastRun?.status, "succeeded");
  assert.equal(summary.daysSinceSuccess, 16);
  assert.equal(summary.isStale, true);
});

test("una corrida exitosa de hace pocos días no se marca como desactualizada", () => {
  const summary = summarizeIssuerRuns([run({})], "2026-12-15T00:00:00Z", NOW);
  assert.equal(summary.daysSinceSuccess, 2);
  assert.equal(summary.isStale, false);
});

test("sin ninguna corrida exitosa el emisor queda desactualizado", () => {
  const summary = summarizeIssuerRuns([run({ status: "failed", error: "stage=fetch" })], null, NOW);
  assert.equal(summary.daysSinceSuccess, null);
  assert.equal(summary.isStale, true);
});

test("un emisor sin corridas no se marca como desactualizado", () => {
  const summary = summarizeIssuerRuns([], null, NOW);
  assert.equal(summary.lastRun, null);
  assert.equal(summary.lastError, null);
  assert.equal(summary.isStale, false);
});

test("el último error es el de la corrida reciente más nueva que falló", () => {
  const summary = summarizeIssuerRuns(
    [
      run({ started_at: "2026-12-15T00:00:00Z" }),
      run({ started_at: "2026-12-11T00:00:00Z", status: "failed", error: "stage=processing; failed_items=3" }),
      run({ started_at: "2026-12-08T00:00:00Z", status: "failed", error: "stage=processing; failed_items=9" }),
    ],
    "2026-12-15T00:00:00Z",
    NOW,
  );
  assert.equal(summary.lastError?.at, "2026-12-11T00:00:00Z");
  assert.equal(summary.lastError?.text, "Procesamiento: 3 beneficios fallaron al procesarse");
});

test("describe errores de extracción con su mensaje, sin el nombre de la excepción", () => {
  assert.equal(
    describeRunError(
      "stage=fetch; exception=NetworkRequestError; message=NetworkRequestError: HTTP 504 exhausted 3 attempts for https://example.cl/api; retry",
    ),
    "Extracción: HTTP 504 exhausted 3 attempts for https://example.cl/api; retry",
  );
});

test("describe el freno por caída del catálogo", () => {
  assert.equal(
    describeRunError("stage=expiry_guardrail; scope=catalog_count; current=12; reference=17; min_ratio=0.9"),
    "Vencimiento: el catálogo bajó de 17 a 12 beneficios; no se venció ninguno",
  );
});

test("describe la corrida abandonada", () => {
  assert.equal(
    describeRunError("stage=lease; reason=expired; recovered_by_run=abc"),
    "Ejecución: la corrida quedó abandonada y otra la cerró",
  );
});

test("un error sin formato conocido se muestra tal cual", () => {
  assert.equal(describeRunError("boom"), "boom");
});

test("los estados de scraper_runs tienen etiqueta en español", () => {
  assert.equal(scraperRunStatusLabel("succeeded"), "Exitosa");
  assert.equal(scraperRunStatusLabel("failed"), "Fallida");
  assert.equal(scraperRunStatusLabel("close_uncertain"), "Cierre incierto");
  assert.equal(scraperRunStatusLabel("otro"), "otro");
});
