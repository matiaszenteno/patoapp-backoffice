import assert from "node:assert/strict";
import test from "node:test";

import {
  campaignState,
  capNotice,
  interruptedSend,
  type CommercialCampaign,
  monthDays,
  monthLabel,
  parseQuote,
  planQuotas,
  sendConfirmation,
  shiftMonth,
} from "../src/lib/commercialCampaigns.ts";

const TODAY = "2027-03-10";
const push = (status: string) => ({ id: "p", title: "t", body: "b", status, sent_count: null, error_message: null });
const campaign = (values: Partial<CommercialCampaign> = {}): CommercialCampaign => ({
  id: "c",
  issuer_id: "i1",
  contract_id: "k1",
  name: "Campaña",
  planned_on: TODAY,
  audience_size: 10,
  credits: 0,
  issuers: { name: "Banco Ejemplo" },
  notification_campaigns: null,
  ...values,
});

test("el mes parte en lunes y respeta su largo", () => {
  assert.deepEqual(monthDays("2027-03").slice(0, 2), ["2027-03-01", "2027-03-02"]); // lunes
  const august = monthDays("2027-08"); // domingo
  assert.equal(august.filter((day) => day === null).length, 6);
  assert.equal(august.at(-1), "2027-08-31");
  assert.equal(monthDays("2028-02").at(-1), "2028-02-29");
});

test("cambia de mes cruzando el año", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
  assert.equal(monthLabel("2027-01"), "Enero de 2027");
});

test("el estado sale de la push; sin envío, de la fecha", () => {
  assert.equal(campaignState(campaign(), TODAY), "reserved");
  assert.equal(campaignState(campaign({ planned_on: "2027-03-09" }), TODAY), "late");
  assert.equal(campaignState(campaign({ notification_campaigns: push("draft") }), TODAY), "reserved");
  assert.equal(campaignState(campaign({ notification_campaigns: push("pending") }), TODAY), "approved");
  assert.equal(campaignState(campaign({ planned_on: "2027-03-01", notification_campaigns: push("sent") }), TODAY), "sent");
});

test("el cupo cuenta sólo lo pagado por el plan", () => {
  const contract = (name: string, campaigns_per_month: number) => ({
    issuer_id: "i1",
    issuers: { name: "Banco Ejemplo" },
    commercial_plans: { name, campaigns_per_month },
  });
  const campaigns = [
    campaign(),
    campaign({ id: "c2", contract_id: null, credits: 1 }),
    campaign({ id: "c3", issuer_id: "i2" }),
  ];
  const [row, ...rest] = planQuotas([contract("Oficial", 0), contract("Estratégico", 2)], campaigns);
  assert.deepEqual([row.plan, row.used, row.quota, rest.length], ["Estratégico", 1, 2, 0]);
  assert.deepEqual(planQuotas([contract("Oficial", 0)], campaigns), []);
});

test("el tope avisa al llegar y al pasarse", () => {
  assert.equal(capNotice(5, 6).warn, false);
  assert.match(capNotice(6, 6).text, /Se llegó al tope/);
  assert.match(capNotice(7, 6).text, /Se pasó el tope/);
  assert.equal(capNotice(9, null).warn, false);
});

test("la confirmación dice a cuántos llega, qué cuesta y si no es el día agendado", () => {
  const quote = { audience_size: 501, credits: 2 };
  const plan = sendConfirmation(campaign(), "Hola", quote, TODAY);
  assert.match(plan, /501 persona/);
  assert.match(plan, /cupo del plan/);
  assert.doesNotMatch(plan, /agendada/);
  const credits = sendConfirmation(campaign({ contract_id: null, planned_on: "2027-03-12" }), "Hola", quote, TODAY);
  assert.match(credits, /2 crédito/);
  assert.match(credits, /agendada para el 12-03-2027/);
});

const counts = (values: object) => ({
  campaign_id: "p", total: 0, selected: 0, skipped: 0, sending: 0, expo_accepted: 0,
  receipt_ok: 0, receipt_failed: 0, failed: 0, opened: 0, ...values,
});

test("un envío fallido a medias no se repite y dice cuántos lo recibieron", () => {
  const partial = interruptedSend("failed", counts({ expo_accepted: 90, receipt_ok: 8, opened: 2, sending: 3, failed: 5 }));
  assert.equal(partial.canResend, false);
  assert.match(partial.text, /100 persona\(s\) y otras 3/);
  assert.equal(interruptedSend("failed", counts({ sending: 1 })).canResend, false);
});

test("un envío que no llegó a nadie se puede repetir", () => {
  assert.equal(interruptedSend("failed", null).canResend, true);
  assert.equal(interruptedSend("failed", counts({ failed: 4, skipped: 1, selected: 2 })).canResend, true);
});

test("un envío detenido se continúa, no se reenvía", () => {
  const stopped = interruptedSend("sending", counts({ expo_accepted: 100, selected: 150 }));
  assert.deepEqual([stopped.canResend, stopped.canContinue], [false, true]);
  assert.match(stopped.text, /Faltan 150/);
  assert.equal(interruptedSend("sending", null).canContinue, true);
  assert.equal(interruptedSend("sending", counts({ expo_accepted: 9, sending: 1 })).canContinue, false);
});

test("rechaza una cotización con otra forma", () => {
  assert.deepEqual(parseQuote([{ audience_size: 3, credits: 1 }]), { audience_size: 3, credits: 1 });
  assert.equal(parseQuote([]), null);
  assert.equal(parseQuote(null), null);
});
