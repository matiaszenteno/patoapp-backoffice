import { useState } from "react";

import {
  buildAgentTask,
  osmLookupUrl,
  parseAgentResults,
  refId,
  toProposal,
  type CandidateKind,
  type LocationCandidate,
  type OsmPlace,
  type ProposalInsert,
  type ProposalTarget,
} from "../../lib/locationProposals";
import { selectCls } from "../../lib/styles";
import { supabase } from "../../lib/supabase";

type Preview = { rows: Array<ProposalInsert & { merchant_name: string }>; skipped: number };

const buttonCls =
  "rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60";

async function fetchTargets(refs: string[]): Promise<Map<string, ProposalTarget>> {
  const targets = new Map<string, ProposalTarget>();
  const ids = (kind: CandidateKind) =>
    [...new Set(refs.map(refId).filter((ref) => ref.kind === kind).map((ref) => ref.id))];
  const locationIds = ids("address");
  const merchantIds = ids("merchant");

  if (locationIds.length > 0) {
    const { data, error } = await supabase
      .from("merchant_locations")
      .select("id, merchant_id, address, merchants(name)")
      .in("id", locationIds)
      .in("resolution_status", ["pending", "failed"])
      .is("obsolete_at", null);
    if (error) throw new Error(error.message);
    for (const row of data) {
      const merchant = row.merchants as unknown as { name: string } | null;
      targets.set(row.id, { merchant_id: row.merchant_id, merchant_name: merchant?.name ?? "", address: row.address });
    }
  }
  if (merchantIds.length > 0) {
    const { data, error } = await supabase.from("merchants").select("id, name").in("id", merchantIds);
    if (error) throw new Error(error.message);
    for (const row of data) targets.set(row.id, { merchant_id: row.id, merchant_name: row.name, address: null });
  }
  return targets;
}

async function fetchPlaces(osmIds: string[]): Promise<OsmPlace[]> {
  if (osmIds.length === 0) return [];
  const response = await fetch(osmLookupUrl(osmIds)).catch(() => null);
  if (!response?.ok) throw new Error("OpenStreetMap no respondió. Espera un minuto y vuelve a intentarlo.");
  return await response.json() as OsmPlace[];
}

export function ProposalBatch({ onSaved }: { onSaved: () => void }) {
  const [kind, setKind] = useState<CandidateKind>("address");
  const [limit, setLimit] = useState(20);
  const [task, setTask] = useState("");
  const [answer, setAnswer] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"prepare" | "check" | "save" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (step: "prepare" | "check" | "save", action: () => Promise<string | null>) => {
    setBusy(step);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ ok: true, text });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Ocurrió un error inesperado." });
    } finally {
      setBusy(null);
    }
  };

  const prepare = () => run("prepare", async () => {
    const { data, error } = await supabase.rpc("get_location_proposal_candidates", { p_kind: kind, p_limit: limit });
    if (error) throw new Error(error.message);
    const candidates = (data ?? []) as LocationCandidate[];
    if (candidates.length === 0) {
      setTask("");
      return "No quedan pendientes de este tipo.";
    }
    const text = buildAgentTask(kind, candidates);
    setTask(text);
    const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
    return `${candidates.length} pendientes. ${copied ? "La tarea quedó copiada: pégala" : "Copia la tarea y pégala"} en tu propia sesión de Claude.`;
  });

  const check = () => run("check", async () => {
    setPreview(null);
    const results = parseAgentResults(answer);
    const targets = await fetchTargets(results.map((result) => result.ref));
    const known = results.filter((result) => targets.has(refId(result.ref).id));
    const places = await fetchPlaces(known.flatMap((result) => result.osm ?? []));
    setPreview({
      rows: known.map((result) => {
        const target = targets.get(refId(result.ref).id)!;
        return { ...toProposal(result, target, places), merchant_name: target.merchant_name };
      }),
      skipped: results.length - known.length,
    });
    return null;
  });

  const save = () => run("save", async () => {
    if (!preview) return null;
    let saved = 0;
    let repeated = 0;
    // Una por una: si otra persona ya propuso la misma, sólo se salta esa.
    for (const { merchant_name: _name, ...row } of preview.rows) {
      const { error } = await supabase.from("merchant_location_proposals").insert(row);
      if (!error) saved += 1;
      else if (error.code === "23505") repeated += 1;
      else {
        onSaved();
        throw new Error(`Se guardaron ${saved} de ${preview.rows.length}. Falló: ${error.message}`);
      }
    }
    setPreview(null);
    setAnswer("");
    setTask("");
    onSaved();
    return `Se guardaron ${saved}.${repeated ? ` ${repeated} ya tenían una propuesta abierta.` : ""}`;
  });

  const found = preview?.rows.filter((row) => row.status === "pending").length ?? 0;

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
          Qué buscar
          <select className={selectCls} onChange={(e) => setKind(e.target.value as CandidateKind)} value={kind}>
            <option value="address">Direcciones sin punto en el mapa</option>
            <option value="merchant">Comercios sin dirección</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
          Cantidad
          <select className={selectCls} onChange={(e) => setLimit(Number(e.target.value))} value={limit}>
            {[5, 10, 20, 50].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <button className={buttonCls} disabled={busy !== null} onClick={prepare} type="button">
          {busy === "prepare" ? "Preparando..." : "Preparar tarea para Claude"}
        </button>
      </div>

      {task && (
        <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
          Tarea
          <textarea
            className="h-32 rounded-md border border-stone-200 bg-stone-50 p-2 font-mono text-xs text-stone-700"
            onFocus={(e) => e.target.select()}
            readOnly
            value={task}
          />
        </label>
      )}

      <label className="flex flex-col gap-1 text-xs font-medium text-stone-600">
        Respuesta de Claude
        <textarea
          className="h-24 rounded-md border border-stone-200 bg-white p-2 font-mono text-xs text-stone-700"
          onChange={(e) => { setAnswer(e.target.value); setPreview(null); }}
          placeholder='[{"ref": "...", "osm": "node/123", ...}]'
          value={answer}
        />
      </label>
      <div>
        <button className={buttonCls} disabled={busy !== null || !answer.trim()} onClick={check} type="button">
          {busy === "check" ? "Comprobando en OpenStreetMap..." : "Comprobar respuesta"}
        </button>
      </div>

      {preview && (
        <div className="flex flex-col gap-3 rounded-md border border-stone-200 bg-stone-50 p-3 text-sm text-stone-700">
          <p>
            {found} con punto confirmado por OpenStreetMap y {preview.rows.length - found} sin resultado.
            {preview.skipped > 0 && ` ${preview.skipped} no se cargarán porque ya no están vigentes.`}
          </p>
          <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto text-xs">
            {preview.rows.map((row, index) => (
              <li key={index}>
                <strong>{row.merchant_name}</strong>, {row.address ?? "sin dirección"}:{" "}
                {row.status === "pending" ? "con punto." : "sin resultado."} {row.notes}
              </li>
            ))}
          </ul>
          <p className="text-xs text-stone-500">
            Guardar no publica nada. Lo que quedó sin resultado no vuelve a salir en una tanda por 90 días.
          </p>
          <div>
            <button className={buttonCls} disabled={busy !== null || preview.rows.length === 0} onClick={save} type="button">
              {busy === "save" ? "Guardando..." : "Guardar resultado"}
            </button>
          </div>
        </div>
      )}

      {message && (
        <p className={`text-sm ${message.ok ? "text-stone-600" : "text-red-700"}`} role="status">{message.text}</p>
      )}
    </section>
  );
}
