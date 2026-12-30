import assert from "node:assert/strict";
import test from "node:test";

import { formFromDraft, type FormState } from "../src/lib/classification/draft.ts";
import {
  getPendingFields,
  getPrimaryAction,
  getReviewTask,
} from "../src/lib/classification/task.ts";

const LABELS = { channel: "Canal", image_url: "Imagen" };

function makeVals(overrides: Partial<FormState> = {}): FormState {
  return {
    ...formFromDraft({ channel: "physical", ends_at: "2026-08-31", title: "20% en Nike" }, null, null),
    ...overrides,
  };
}

test("el caso dominante es una duda sobre las reglas, no un campo faltante", () => {
  const task = getReviewTask(["needs_manual_review"], {
    "needs_review:rules_uncertain": { reason: "rules_uncertain", source: "ai" },
  });

  assert.equal(task.confirmsReview, true);
  assert.deepEqual(task.missingFields, []);
  assert.ok(task.doubtFields.includes("br_max_cap"));
  assert.equal(task.expired, false);
});

test("confirmar una duda no exige llenar nada", () => {
  const task = getReviewTask(["needs_manual_review"], {
    "needs_review:rules_uncertain": { reason: "rules_uncertain", source: "ai" },
  });
  const action = getPrimaryAction(task, makeVals(), LABELS);

  assert.equal(action.label, "Confirmar y publicar");
  assert.equal(action.disabledReason, null);
  assert.equal(action.needsConfirmation, false);
});

test("un campo faltante bloquea la publicación hasta completarlo", () => {
  const task = getReviewTask(["image_url_missing"], null);
  assert.deepEqual(task.missingFields, ["image_url"]);

  const vacio = getPrimaryAction(task, makeVals({ image_url: "" }), LABELS);
  assert.equal(vacio.disabledReason, "Completá Imagen");

  const lleno = getPrimaryAction(task, makeVals({ image_url: "https://ej.cl/a.webp" }), LABELS);
  assert.equal(lleno.disabledReason, null);
  assert.equal(lleno.label, "Guardar y publicar");
});

test("combina un campo faltante con una duda en una sola tarea", () => {
  // Caso real en producción: ["channel_missing", "needs_manual_review"].
  const task = getReviewTask(["channel_missing", "needs_manual_review"], {
    "needs_review:rules_uncertain": { reason: "rules_uncertain", source: "ai" },
  });

  assert.deepEqual(task.missingFields, ["channel"]);
  assert.equal(task.confirmsReview, true);

  const vals = makeVals({ channel: "" });
  assert.deepEqual(getPendingFields(task, vals), ["channel"]);
  assert.equal(getPrimaryAction(task, vals, LABELS).disabledReason, "Completá Canal");
  assert.equal(getPrimaryAction(task, vals, LABELS).label, "Confirmar y publicar");
});

test("un beneficio vencido exige confirmación explícita antes de publicar", () => {
  // Publicar acá expone una oferta muerta a usuarios finales de la app.
  const task = getReviewTask(["benefit_expired"], null);
  assert.equal(task.expired, true);

  const action = getPrimaryAction(task, makeVals(), LABELS);
  assert.equal(action.needsConfirmation, true);
  assert.equal(action.label, "Publicar con esta vigencia");
});

test("una vigencia inválida enfoca ambas fechas aunque solo venga como blocker", () => {
  const task = getReviewTask(["validity_invalid"], null);

  assert.equal(task.validityInvalid, true);
  assert.deepEqual(task.doubtFields, ["starts_at", "ends_at"]);
  assert.equal(
    getPrimaryAction(task, makeVals(), LABELS).label,
    "Corregir vigencia y publicar",
  );
});

test("una razón de vigencia inválida enfoca las fechas y requiere confirmación humana", () => {
  const task = getReviewTask(["needs_manual_review"], {
    "needs_review:validity_invalid": { reason: "validity_invalid", source: "scraper" },
  });

  assert.equal(task.confirmsReview, true);
  assert.equal(task.validityInvalid, true);
  assert.deepEqual(task.doubtFields, ["starts_at", "ends_at"]);
});

test("no permite reenviar un rango todavía invertido", () => {
  const task = getReviewTask(["validity_invalid", "needs_manual_review"], {
    "needs_review:validity_invalid": { reason: "validity_invalid", source: "scraper" },
  });
  const action = getPrimaryAction(
    task,
    makeVals({ starts_at: "2026-12-21", ends_at: "2026-02-27" }),
    LABELS,
  );

  assert.equal(
    action.disabledReason,
    "La fecha de inicio no puede ser posterior a la fecha de término",
  );
  assert.equal(action.label, "Corregir vigencia y publicar");
});

test("permite corregir el rango o vaciar un extremo ambiguo", () => {
  const task = getReviewTask(["validity_invalid"], null);

  assert.equal(
    getPrimaryAction(
      task,
      makeVals({ starts_at: "2026-02-01", ends_at: "2026-02-27" }),
      LABELS,
    ).disabledReason,
    null,
  );
  assert.equal(
    getPrimaryAction(task, makeVals({ starts_at: "", ends_at: "2026-02-27" }), LABELS)
      .disabledReason,
    null,
  );
});

test("no deja publicar un vencido sin fecha de término", () => {
  const task = getReviewTask(["benefit_expired"], null);
  const action = getPrimaryAction(task, makeVals({ ends_at: "" }), LABELS);

  assert.equal(action.disabledReason, "Corregí la fecha de término antes de publicar");
});

test("un conflicto de la fuente avisa que guardar quizás no publica", () => {
  // clear_manual_review no limpia estas razones aunque la corrección traiga needs_review=false.
  for (const reason of [
    "source_conflict",
    "source_offer_operation_incomplete",
    "source_offer_unrepresented",
    "validity_conflict",
  ]) {
    const task = getReviewTask([reason, "needs_manual_review"], { [`needs_review:${reason}`]: { reason } });
    const action = getPrimaryAction(task, makeVals(), LABELS, { rerunsPipeline: true });

    assert.equal(action.label, "Guardar corrección", reason);
    assert.match(action.notice ?? "", /Puede seguir en revisión/);
    assert.equal(action.disabledReason, null);
  }
});

test("no deja guardar un campo vaciado que el pipeline conservaría", () => {
  const task = getReviewTask([], null);
  const action = getPrimaryAction(task, makeVals({ channel: "" }), LABELS, { unclearable: ["channel"] });

  assert.equal(action.disabledReason, "No se puede dejar vacío: Canal");
});

test("un vencido con otra razón de revisión conserva la confirmación explícita", () => {
  const task = getReviewTask(["benefit_expired", "needs_manual_review"], {
    "needs_review:stale_correction": { reason: "stale_correction" },
  });

  assert.equal(getPrimaryAction(task, makeVals(), LABELS).needsConfirmation, true);
});

test("una corrección obsoleta ofrece publicar sólo si la edición corre el pipeline completo", () => {
  const task = getReviewTask(["needs_manual_review"], {
    "needs_review:stale_correction": { reason: "stale_correction" },
  });

  const soloConfirmar = getPrimaryAction(task, makeVals(), LABELS);
  assert.equal(soloConfirmar.label, "Guardar corrección");
  assert.match(soloConfirmar.notice ?? "", /título o la categoría/);

  const conTitulo = getPrimaryAction(task, makeVals(), LABELS, { rerunsPipeline: true });
  assert.equal(conTitulo.label, "Confirmar y publicar");
  assert.equal(conTitulo.notice, null);
});

test("no duplica campos cuando dos blockers apuntan al mismo", () => {
  const task = getReviewTask(["description_missing", "ai_description_missing"], null);
  assert.deepEqual(task.missingFields, ["ai_description"]);
});

test("un blocker sin campo asociado no inventa uno", () => {
  const task = getReviewTask(["semantic_vector_missing"], null);
  assert.deepEqual(task.missingFields, []);
});
