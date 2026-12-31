import { useCallback, useEffect, useState } from "react";

import { ProposalBatch } from "../components/locations/ProposalBatch";
import { ProposalCard, type Proposal } from "../components/locations/ProposalCard";
import { supabase } from "../lib/supabase";

type Tab = "pending" | "review";

const PAGE_SIZE = 10;
const TABS: Array<{ id: Tab; label: string; empty: string }> = [
  { id: "pending", label: "Por revisar", empty: "No hay ubicaciones por revisar. Prepara una tanda para sumar más." },
  { id: "review", label: "Con diferencias", empty: "No hay ubicaciones con diferencias." },
];

export function Ubicaciones() {
  const [tab, setTab] = useState<Tab>("pending");
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showBatch, setShowBatch] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("merchant_location_proposals")
      .select(
        "id, merchant_id, merchant_location_id, address, latitude, longitude, osm_type, osm_id, osm_label, sources, notes, google_check, merchants(name)",
        { count: "exact" },
      )
      .eq("status", tab)
      .order("created_at")
      .order("id")
      .limit(PAGE_SIZE)
      .then(({ data, count, error: loadError }) => {
        if (cancelled) return;
        setError(loadError?.message ?? null);
        setProposals(loadError ? null : (data as unknown as Proposal[]));
        setTotal(count ?? 0);
      });
    return () => { cancelled = true; };
  }, [tab, version]);

  const handleResolved = (text: string) => {
    setMessage(text);
    reload();
  };

  return (
    <div className="h-full overflow-y-auto">
      {/* Deja libre el costado derecho, donde se abre la ventana de Google Maps. */}
      <div className="flex max-w-4xl min-[1200px]:max-w-[min(56rem,calc(100vw-42.5rem))] flex-col gap-5 p-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h1 className="text-lg font-semibold text-stone-900">Ubicaciones</h1>
            <p className="text-sm text-stone-500">
              El punto que se publica es siempre el de OpenStreetMap. Google Maps sirve sólo para comparar antes de aprobar.
            </p>
          </div>
          <button
            aria-expanded={showBatch}
            className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
            onClick={() => setShowBatch((current) => !current)}
            type="button"
          >
            {showBatch ? "Ocultar tanda" : "Preparar tanda"}
          </button>
        </header>

        {showBatch && <ProposalBatch onSaved={reload} />}

        <div className="flex gap-1 border-b border-stone-200">
          {TABS.map(({ id, label }) => (
            <button
              aria-pressed={tab === id}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
                tab === id ? "border-stone-900 text-stone-900" : "border-transparent text-stone-500 hover:text-stone-800"
              }`}
              key={id}
              onClick={() => { setProposals(null); setMessage(null); setTab(id); }}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>

        {message && <p className="text-sm text-stone-600" role="status">{message}</p>}
        {error && <p className="text-sm text-red-700" role="alert">No se pudieron cargar las ubicaciones: {error}</p>}
        {!error && proposals === null && <p className="text-sm text-stone-500">Cargando...</p>}
        {proposals?.length === 0 && (
          <p className="text-sm text-stone-500">{TABS.find(({ id }) => id === tab)?.empty}</p>
        )}
        {proposals && proposals.length > 0 && (
          <>
            <p className="text-xs text-stone-500">
              {total > proposals.length ? `Mostrando ${proposals.length} de ${total}.` : `${total} en total.`}
            </p>
            {proposals.map((proposal) => (
              <ProposalCard key={proposal.id} onResolved={handleResolved} proposal={proposal} />
            ))}
          </>
        )}
      </div>
    </div>
  );
}
