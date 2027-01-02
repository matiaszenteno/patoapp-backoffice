import { useEffect, useRef, useState, type MouseEvent } from "react";
import { MapContainer, Marker, TileLayer } from "react-leaflet";

import { googleMapsUrl } from "../../lib/locationProposals";
import { supabase } from "../../lib/supabase";

export type Proposal = {
  id: string;
  merchant_id: string;
  merchant_location_id: string | null;
  address: string;
  latitude: number;
  longitude: number;
  osm_type: string;
  osm_id: number;
  osm_label: string | null;
  sources: string[];
  notes: string | null;
  google_check: "match" | "mismatch" | "not_found" | null;
  merchants: { name: string } | null;
};

type Decision = "match" | "mismatch" | "not_found" | "discard";

const secondaryCls =
  "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50";
const linkCls = "text-sm font-medium text-stone-800 underline hover:text-stone-600";

/** Abre Google Maps en una ventana a la derecha de la tarjeta, sin tapar su mapa ni sus botones.
 *  No se incrusta: sus condiciones (3.2.3 e) no permiten mostrarlo junto a otro mapa. Si el
 *  navegador bloquea la ventana, el enlace sigue su curso y abre una pestaña. Cada propuesta
 *  abre otra: Google aísla la suya (Cross-Origin-Opener-Policy) y no se puede reutilizar. */
function openBeside(event: MouseEvent<HTMLAnchorElement>) {
  // availLeft y availTop: con dos monitores, la ventana queda en el mismo que el backoffice.
  const { availWidth, availHeight, availLeft = 0, availTop = 0 } = window.screen as Screen & {
    availLeft?: number;
    availTop?: number;
  };
  const zoom = window.outerWidth / window.innerWidth;
  const cardEnd = window.screenX + event.currentTarget.closest("article")!.getBoundingClientRect().right * zoom;
  const screenEnd = availLeft + availWidth;
  const width = Math.round(Math.min(640, Math.max(420, screenEnd - cardEnd - 8)));
  const beside = window.open(
    event.currentTarget.href,
    "_blank",
    `popup,width=${width},height=${availHeight},left=${screenEnd - width},top=${availTop}`,
  );
  if (!beside) return;
  beside.opener = null;
  event.preventDefault();
}

/** El mapa se carga al llegar a la tarjeta: OpenStreetMap pide no descargar lo que nadie mira. */
function PointMap({ position }: { position: [number, number] }) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setVisible(true);
      observer.disconnect();
    });
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="isolate h-64 overflow-hidden rounded-lg bg-stone-100" ref={box}>
      {visible && (
        <MapContainer center={position} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }} zoom={17}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <Marker position={position} />
        </MapContainer>
      )}
    </div>
  );
}

export function ProposalCard({ proposal, onResolved }: { proposal: Proposal; onResolved: (message: string) => void }) {
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nearby, setNearby] = useState<string | null>(null);
  const { merchant_id, latitude, longitude } = proposal;
  const name = proposal.merchants?.name ?? "Comercio";
  const position: [number, number] = [proposal.latitude, proposal.longitude];

  // Aquí no se fusionan alias como en la ruta de Google: se avisa si el comercio ya tiene
  // un punto a unos 50 metros.
  useEffect(() => {
    let cancelled = false;
    supabase
      .from("merchant_locations")
      .select("address, label")
      .eq("merchant_id", merchant_id)
      .is("obsolete_at", null)
      .gte("latitude", latitude - 0.0005)
      .lte("latitude", latitude + 0.0005)
      .gte("longitude", longitude - 0.0005)
      .lte("longitude", longitude + 0.0005)
      .limit(1)
      .then(({ data, error: nearbyError }) => {
        if (cancelled) return;
        if (nearbyError) setNearby("No se pudo comprobar si el comercio ya tiene un punto cerca.");
        else if (data.length > 0) {
          setNearby(`El comercio ya tiene un punto muy cerca: ${data[0].address ?? data[0].label ?? "sin dirección"}. Puede ser el mismo local.`);
        }
      });
    return () => { cancelled = true; };
  }, [merchant_id, latitude, longitude]);

  const decide = async (decision: Decision) => {
    setSaving(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc("review_merchant_location_proposal", {
      p_decision: decision,
      p_proposal_id: proposal.id,
    });
    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    onResolved(
      decision === "match"
        ? `${name}: ubicación publicada.`
        : decision === "discard"
        ? `${name}: propuesta descartada.`
        : `${name}: no se publicó y quedó en Con diferencias.`,
    );
  };

  return (
    <article className="grid gap-4 rounded-lg border border-stone-200 bg-white p-4 md:grid-cols-[18rem_minmax(0,1fr)]">
      <PointMap position={position} />
      <div className="flex min-w-0 flex-col gap-3">
        <div>
          <h2 className="font-semibold text-stone-900">{name}</h2>
          <p className="text-sm text-stone-700">{proposal.address}</p>
          <p className="text-xs text-stone-500">
            {proposal.merchant_location_id
              ? "Dirección entregada por el emisor, sin punto en el mapa."
              : "Dirección encontrada por el agente. El comercio no tenía ninguna."}
          </p>
        </div>
        <p className="text-sm text-stone-700">
          <span className="font-medium">OpenStreetMap:</span> {proposal.osm_label}
        </p>
        {proposal.notes && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{proposal.notes}</p>
        )}
        {nearby && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{nearby}</p>
        )}
        {proposal.google_check && (
          <p className="text-sm text-stone-700">
            Última revisión: {proposal.google_check === "mismatch" ? "no coincide" : "no aparece"} en Google Maps.
          </p>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <a
            className={linkCls}
            href={`https://www.openstreetmap.org/${proposal.osm_type}/${proposal.osm_id}`}
            rel="noreferrer"
            target="_blank"
          >
            Ver en OpenStreetMap
          </a>
          {proposal.sources.filter((url) => /^https?:\/\//i.test(url)).map((url, index) => (
            <a className={linkCls} href={url} key={url} rel="noreferrer" target="_blank" title={url}>
              Fuente {index + 1}
            </a>
          ))}
        </div>

        <div className="flex flex-col gap-2 border-t border-stone-100 pt-3">
          <a
            className="self-start rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
            href={googleMapsUrl(name, proposal.address)}
            onClick={(event) => {
              setChecked(true);
              openBeside(event);
            }}
            rel="noreferrer"
            target="_blank"
          >
            Comparar en Google Maps
          </a>
          <p className="text-xs text-stone-500">
            {checked
              ? "¿El local aparece en el mismo lugar que en este mapa? Cierra la ventana de Google antes de seguir."
              : "Ábrelo para comparar. Sólo se guarda tu respuesta, nada de Google."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="rounded-md bg-stone-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
              disabled={!checked || saving}
              onClick={() => decide("match")}
              type="button"
            >
              Coincide, publicar
            </button>
            <button className={secondaryCls} disabled={!checked || saving} onClick={() => decide("mismatch")} type="button">
              No coincide
            </button>
            <button className={secondaryCls} disabled={!checked || saving} onClick={() => decide("not_found")} type="button">
              No aparece
            </button>
            <button
              className="px-2 text-sm text-stone-500 hover:text-stone-800 disabled:opacity-50"
              disabled={saving}
              onClick={() => decide("discard")}
              type="button"
            >
              Descartar
            </button>
          </div>
          {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        </div>
      </div>
    </article>
  );
}
