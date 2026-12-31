import assert from "node:assert/strict";
import test from "node:test";

import {
  buildAgentTask,
  communeWarning,
  googleMapsUrl,
  osmLookupUrl,
  osmProblem,
  parseAgentResults,
  toProposal,
  type OsmPlace,
} from "../src/lib/locationProposals.ts";

const ID = "11111111-2222-4333-8444-555555555555";

function place(address: Record<string, string>, overrides: Partial<OsmPlace> = {}): OsmPlace {
  return {
    osm_type: "node", osm_id: 123, lat: "-33.42", lon: "-70.61", name: "",
    display_name: "Avenida Suecia, Providencia",
    address: { country_code: "cl", suburb: "Providencia", ...address },
    ...overrides,
  };
}

test("lee la respuesta sola o dentro de un bloque de código", () => {
  const json = `[{"ref":"direccion:${ID}","osm":"node/123","fuentes":["https://a.cl"],"notas":""}]`;
  assert.equal(parseAgentResults(json)[0].osm, "node/123");
  assert.equal(parseAgentResults("Listo:\n```json\n" + json + "\n```")[0].ref, `direccion:${ID}`);
});

test("rechaza respuestas que no sirven y dice qué fila", () => {
  assert.throws(() => parseAgentResults("no encontré nada"), /No se pudo leer/);
  assert.throws(() => parseAgentResults("[]"), /vacía/);
  assert.throws(() => parseAgentResults(`[{"ref":"direccion:${ID}","osm":"123"}]`), /Fila 1: osm/);
  assert.throws(() => parseAgentResults(`[{"ref":"x"}]`), /ref desconocido/);
  assert.throws(
    () => parseAgentResults(`[{"ref":"direccion:${ID}","fuentes":["javascript:alert(1)"]}]`),
    /Fila 1/,
  );
});

test("el número debe ser el mismo, con su cero inicial, y en la misma calle", () => {
  const suecia = (house_number: string) => place({ house_number, road: "Avenida Suecia" });
  assert.equal(osmProblem("Av. Suecia 0155, Providencia", "Do", suecia("0155")), null);
  assert.equal(osmProblem("Av. Suecia 155-A, Providencia", "Do", suecia("151;155")), null);
  assert.match(osmProblem("Av. Suecia 0155, Providencia", "Do", suecia("155"))!, /no confirma/);
  assert.match(osmProblem("Los Leones 0155, Providencia", "Do", suecia("0155"))!, /no confirma/);
  assert.match(osmProblem("Av. Suecia 0155", "Do", place({ road: "Avenida Suecia" }))!, /no confirma/);
});

test("el propio local sirve aunque no tenga número", () => {
  const local = place({ road: "Avenida Kennedy" }, { name: "Café Tamango" });
  assert.equal(osmProblem("Mall Sport, Las Condes", "Tamango", local), null);
  assert.match(osmProblem("Mall Sport, Las Condes", "Loop", local)!, /no confirma/);
});

test("un punto fuera de Chile no se propone", () => {
  assert.match(
    osmProblem("Suecia 155", "Do", place({ country_code: "ar", house_number: "155", road: "Suecia" }))!,
    /fuera de Chile/,
  );
});

test("avisa cuando la dirección no nombra la comuna del punto", () => {
  assert.equal(communeWarning("Suecia 0155, Providencia", place({})), null);
  assert.match(communeWarning("Suecia 0155", place({}))!, /Providencia/);
  assert.match(communeWarning("Suecia 0155, Santiago", place({ city: "Santiago" }))!, /Providencia/);
});

test("la coordenada sale de OpenStreetMap y lo no confirmado queda sin resultado", () => {
  const target = { merchant_id: "m", merchant_name: "Do", address: "Suecia 0155, Providencia" };
  const [result] = parseAgentResults(`[{"ref":"direccion:${ID}","osm":"node/123","notas":"El sitio dice piso 2."}]`);
  const good = toProposal(result, target, [place({ house_number: "0155", road: "Avenida Suecia" })]);
  assert.deepEqual(
    [good.status, good.latitude, good.longitude, good.osm_id, good.merchant_location_id, good.notes],
    ["pending", -33.42, -70.61, 123, ID, "El sitio dice piso 2."],
  );

  const bad = toProposal(result, target, [place({ house_number: "155", road: "Avenida Suecia" })]);
  assert.deepEqual([bad.status, bad.latitude, bad.osm_id], ["not_found", null, null]);
  assert.match(bad.notes!, /no confirma.*piso 2/);
  assert.match(toProposal(result, target, []).notes!, /no existe/);
});

test("un comercio sin dirección usa la que trajo el agente", () => {
  const target = { merchant_id: ID, merchant_name: "Do", address: null };
  const osm = [place({ house_number: "0155", road: "Avenida Suecia" })];
  const parse = (extra: string) => parseAgentResults(`[{"ref":"comercio:${ID}","osm":"node/123"${extra}}]`)[0];
  const good = toProposal(parse(',"direccion":"Suecia 0155, Providencia"'), target, osm);
  assert.deepEqual([good.status, good.address, good.merchant_location_id], ["pending", "Suecia 0155, Providencia", null]);
  assert.match(toProposal(parse(""), target, osm).notes!, /Falta la dirección/);
});

test("arma la consulta a OpenStreetMap y la búsqueda de Google sin nuestra coordenada", () => {
  assert.match(osmLookupUrl(["node/1", "way/2", "node/1"]), /osm_ids=N1,W2$/);
  assert.equal(
    googleMapsUrl("Do & Co", "Suecia 0155"),
    "https://www.google.com/maps/search/?api=1&query=Do%20%26%20Co%2C%20Suecia%200155%2C%20Chile",
  );
});

test("la tarea pide dirección sólo cuando el comercio no la tiene", () => {
  const row = {
    merchant_id: ID, merchant_location_id: ID, merchant_name: "Do", address: "Suecia 0155",
    website: null, benefit_url: null,
  };
  const task = buildAgentTask("address", [row]);
  assert.ok(task.includes(`direccion:${ID}`) && task.includes("Suecia 0155"));
  assert.ok(!task.includes('"direccion": "calle'));
  assert.ok(buildAgentTask("merchant", [{ ...row, merchant_location_id: null }]).includes('"direccion": "calle'));
});
