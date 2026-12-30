import assert from "node:assert/strict";
import test from "node:test";

import {
  buildCorrectionFields,
  correctionForDraft,
  formFromDraft,
  getUnclearableFields,
  isCorrectionStale,
  isSupportedDraftSchema,
  type IngestionDraft,
} from "../src/lib/classification/draft.ts";
import { getChangedCorrectionFields, runsFullPipeline } from "../src/lib/correctionReprocess.ts";

function makeDraft(overrides: Partial<IngestionDraft> = {}): IngestionDraft {
  return {
    benefit_id: null,
    draft: {
      ai_description: "20% en Nike los jueves",
      benefit_rules: { days: [4], max_cap: 5000 },
      category_slug: "deporte",
      channel: "physical",
      image_url: "https://example.com/nike.webp",
      needs_review: true,
      title: "20% en Nike",
      value: 20,
      value_type: "percentage",
    },
    draft_status: "needs_review",
    field_provenance: null,
    normalized_version: "2026-07-normalizer-v3",
    publication_blockers: ["needs_manual_review"],
    raw_benefit_id: "8a10ec98-37de-45d9-9a5b-d30fe43e3162",
    run_id: null,
    schema_version: "2026-07-draft-v1",
    source_content_hash: "hash-actual",
    updated_at: "2026-07-18T10:00:00Z",
    ...overrides,
  };
}

test("confirmar sin editar nada produce exactamente la resolución de la revisión", () => {
  // Este es el caso que tenía la cola congelada: 167 raws con needs_manual_review y cero
  // correcciones guardadas, porque resolve_needs_review no tenía ningún control en la UI.
  const draft = makeDraft();
  const cf = buildCorrectionFields({
    blockers: ["needs_manual_review"],
    confirmReview: true,
    draft,
    vals: formFromDraft(draft.draft, null, null),
  });

  assert.deepEqual(cf, { needs_review: false });
});

test("la confirmación dispara un reproceso en vez de quedar en no-op", () => {
  // buildCorrectionReprocessBody devuelve null con cero campos cambiados, y el guardado
  // terminaría en "no cambió ningún campo" sin publicar nunca.
  assert.deepEqual(getChangedCorrectionFields(null, { needs_review: false }), ["needs_review"]);
});

test("no persiste como corrección un campo que sigue igual al draft", () => {
  const draft = makeDraft();
  const cf = buildCorrectionFields({
    blockers: [],
    confirmReview: false,
    draft,
    vals: formFromDraft(draft.draft, null, null),
  });

  assert.deepEqual(cf, {});
});

test("persiste sólo el campo que el operador cambió", () => {
  const draft = makeDraft();
  const vals = { ...formFromDraft(draft.draft, null, null), channel: "online" };
  const cf = buildCorrectionFields({ blockers: [], confirmReview: true, draft, vals });

  assert.deepEqual(cf, { channel: "online", needs_review: false });
});

test("un segundo guardado conserva lo corregido antes que el operador no tocó", () => {
  // El draft ya refleja la corrección anterior de valor (30 -> 40) y la confirmación.
  const draft = makeDraft({ draft: { ...makeDraft().draft, needs_review: false, value: 40 } });
  const applied = { needs_review: false, value: 40 };
  const vals = formFromDraft(draft.draft, applied, null);
  const save = (edits: Partial<typeof vals>) => buildCorrectionFields({
    applied,
    blockers: [],
    confirmReview: false,
    draft,
    vals: { ...vals, ...edits },
  });

  assert.deepEqual(save({ title: "40% en Nike" }), {
    needs_review: false,
    title: "40% en Nike",
    value: 40,
  });
  // Lo que el operador vuelve a cambiar manda sobre lo corregido antes.
  assert.equal(save({ value: "35" }).value, 35);
});

test("vaciar un título ya corregido quita la corrección para que vuelva el de la fuente", () => {
  const draft = makeDraft({ draft: { ...makeDraft().draft, title: "Nike al 20%", value: 40 } });
  const applied = { title: "Nike al 20%", value: 40 };
  const cf = buildCorrectionFields({
    applied,
    blockers: [],
    confirmReview: false,
    draft,
    vals: { ...formFromDraft(draft.draft, applied, null), title: "" },
  });

  assert.deepEqual(cf, { value: 40 });
  assert.equal(runsFullPipeline(getChangedCorrectionFields(applied, cf)), true);
});

test("una fecha anulada antes sigue anulada al volver a guardar", () => {
  const draft = makeDraft({ draft: { ...makeDraft().draft, ends_at: null } });
  const applied = { ends_at: null };
  const vals = formFromDraft(draft.draft, applied, null);
  const cf = buildCorrectionFields({ applied, blockers: [], confirmReview: false, draft, vals });

  assert.deepEqual(cf, { ends_at: null });
});

test("vaciar la imagen se guarda como override a null", () => {
  const draft = makeDraft();
  const vals = { ...formFromDraft(draft.draft, null, null), image_url: "" };
  const cf = buildCorrectionFields({ blockers: [], confirmReview: false, draft, vals });

  assert.deepEqual(cf, { image_url: null });
});

test("un tipo sin monto no guarda un valor ni se reprocesa en cada guardado", () => {
  const draft = makeDraft({ draft: { ...makeDraft().draft, value: null, value_type: "two_for_one" } });
  const applied = { value: 40, value_type: "two_for_one" };
  const vals = formFromDraft(draft.draft, applied, null);
  const cf = buildCorrectionFields({ applied, blockers: [], confirmReview: false, draft, vals });

  assert.deepEqual(cf, { value_type: "two_for_one" });
  assert.deepEqual(getChangedCorrectionFields(cf, cf, draft.draft), []);
});

test("señala los campos vaciados que el pipeline no puede dejar vacíos", () => {
  const draft = makeDraft();
  const vals = formFromDraft(draft.draft, null, null);

  assert.deepEqual(getUnclearableFields(draft, vals), []);
  assert.deepEqual(getUnclearableFields(draft, { ...vals, channel: "", value: "" }), ["channel", "value"]);
  assert.deepEqual(getUnclearableFields(draft, { ...vals, image_url: "", title: "" }), []);
  // Un 2x1 no lleva monto: ahí vaciarlo es lo correcto.
  assert.deepEqual(getUnclearableFields(draft, { ...vals, value: "", value_type: "two_for_one" }), []);
});

test("confirmar tras un cambio del raw conserva la categoría corregida y nada más", () => {
  const draft = makeDraft({ draft: { ...makeDraft().draft, category_slug: "moda" } });
  const applied = correctionForDraft(
    { category_slug: "moda", value: 40 },
    "hash-viejo",
    "2026-07-draft-v1",
    draft,
  );
  const cf = buildCorrectionFields({
    applied,
    blockers: ["needs_manual_review"],
    confirmReview: true,
    draft,
    vals: formFromDraft(draft.draft, applied, null),
  });

  assert.deepEqual(cf, { category_slug: "moda", needs_review: false });
});

test("mergea las reglas para no borrar llaves que el formulario no expone", () => {
  const draft = makeDraft({
    draft: {
      ...makeDraft().draft,
      benefit_rules: { days: [4], display_price: "$9.990", max_cap: 5000 },
    },
  });
  const vals = { ...formFromDraft(draft.draft, null, null), br_max_cap: "8000" };
  const cf = buildCorrectionFields({ blockers: [], confirmReview: false, draft, vals });

  assert.deepEqual(cf.benefit_rules, { days: [4], display_price: "$9.990", max_cap: 8000 });
});

test("vaciar una fecha que traía el draft es un override explícito a null", () => {
  const draft = makeDraft({ draft: { ...makeDraft().draft, ends_at: "2026-08-31" } });
  const vals = { ...formFromDraft(draft.draft, null, null), ends_at: "" };
  const cf = buildCorrectionFields({ blockers: [], confirmReview: false, draft, vals });

  assert.equal(cf.ends_at, null);
});

test("cambiar el método de canje descarta los detalles del método anterior", () => {
  const draft = makeDraft({
    draft: {
      ...makeDraft().draft,
      redemption_details: { code: "NIKE20" },
      redemption_method: "code",
    },
  });
  const vals = {
    ...formFromDraft(draft.draft, null, null),
    rd_code: "",
    rd_url: "https://example.com/qr.png",
    redemption_method: "qr",
  };
  const cf = buildCorrectionFields({ blockers: [], confirmReview: false, draft, vals });

  assert.deepEqual(cf.redemption_details, { qr_url: "https://example.com/qr.png" });
  assert.equal(cf.redemption_method, "qr");
});

test("usa la descripción de la app cuando falta la descripción cruda y ése era el bloqueo", () => {
  const draft = makeDraft({ draft: { ...makeDraft().draft, description_raw: "" } });
  const vals = formFromDraft(draft.draft, null, null);
  const cf = buildCorrectionFields({
    blockers: ["description_missing"],
    confirmReview: true,
    draft,
    vals,
  });

  assert.equal(cf.description_raw, "20% en Nike los jueves");
});

test("una corrección vigente pisa el draft al cargar el formulario", () => {
  const draft = makeDraft();
  const vals = formFromDraft(draft.draft, { channel: "online" }, "revisado a mano");

  assert.equal(vals.channel, "online");
  assert.equal(vals.title, "20% en Nike");
  assert.equal(vals.note, "revisado a mano");
});

test("descarta la corrección anclada a un raw que ya cambió, salvo los campos durables", () => {
  const draft = makeDraft();
  const stale = correctionForDraft(
    { category_slug: "moda", channel: "online" },
    "hash-viejo",
    "2026-07-draft-v1",
    draft,
  );

  assert.deepEqual(stale, { category_slug: "moda" });
});

test("conserva la corrección entera cuando el raw no cambió", () => {
  const draft = makeDraft();
  const fresh = correctionForDraft(
    { category_slug: "moda", channel: "online" },
    "hash-actual",
    "2026-07-draft-v1",
    draft,
  );

  assert.deepEqual(fresh, { category_slug: "moda", channel: "online" });
});

test("recorta también cuando sólo cambió el schema, con el mismo content hash", () => {
  const draft = makeDraft();
  const stale = correctionForDraft(
    { category_slug: "moda", channel: "online" },
    "hash-actual",
    "2026-06-draft-v0",
    draft,
  );

  assert.deepEqual(stale, { category_slug: "moda" });
});

// El banner de la UI se derivaba de una copia de esta regla que sólo miraba el content
// hash: un bump de schema recortaba la corrección sin avisarle al operador. Ahora ambos
// salen de isCorrectionStale, así que este test cubre las dos.
test("isCorrectionStale marca stale por hash, por schema, y no marca cuando ambos calzan", () => {
  const draft = makeDraft();

  assert.equal(isCorrectionStale("hash-viejo", "2026-07-draft-v1", draft), true);
  assert.equal(isCorrectionStale("hash-actual", "2026-06-draft-v0", draft), true);
  assert.equal(isCorrectionStale("hash-actual", "2026-07-draft-v1", draft), false);
  assert.equal(isCorrectionStale(null, null, draft), false);
});

test("acepta los schemas v1 y v2 y rechaza uno que este cliente no conoce", () => {
  assert.equal(isSupportedDraftSchema("2026-07-draft-v1"), true);
  assert.equal(isSupportedDraftSchema("2026-10-draft-v2"), true);
  assert.equal(isSupportedDraftSchema("2099-01-draft-v9"), false);
});

test("sabe si lo que se va a guardar corre el pipeline completo", () => {
  const draft = makeDraft();
  const vals = formFromDraft(draft.draft, null, null);
  const runs = (previous: Record<string, unknown> | null, edits: Partial<typeof vals> = {}) =>
    runsFullPipeline(getChangedCorrectionFields(previous, buildCorrectionFields({
      blockers: ["needs_manual_review"],
      confirmReview: true,
      draft,
      vals: { ...vals, ...edits },
    })));

  assert.equal(runs(null), false);
  assert.equal(runs(null, { ends_at: "2027-01-31", value: "30" }), false);
  assert.equal(runs(null, { title: "20% en Nike los jueves" }), true);
  assert.equal(runs(null, { category_slug: "moda" }), true);
  // Reescribir el título ya corregido no es un cambio; quitarlo sí.
  const previous = { needs_review: false, title: "Nike al 20%" };
  assert.equal(runs(previous, { title: "Nike al 20%" }), false);
  assert.equal(runs(previous), true);
});

// Misma regla que correction_staleness.py: v1 sigue siendo legible, así que una corrección
// hecha contra v1 vale sobre un draft v2 mientras el raw no cambie.
test("una corrección v1 sigue vigente sobre un draft v2 con el mismo raw", () => {
  const draft = makeDraft({ schema_version: "2026-10-draft-v2" });

  assert.equal(isCorrectionStale("hash-actual", "2026-07-draft-v1", draft), false);
  assert.equal(isCorrectionStale("hash-viejo", "2026-07-draft-v1", draft), true);
  assert.equal(isCorrectionStale("hash-actual", "2026-06-draft-v0", draft), true);
});

test("lee los días canónicos del draft como etiquetas del formulario", () => {
  const draft = makeDraft();
  const vals = formFromDraft(draft.draft, null, null);

  assert.equal(vals.br_dias_mode, "specific");
  assert.deepEqual(vals.br_dias_validos, ["jueves"]);
});
