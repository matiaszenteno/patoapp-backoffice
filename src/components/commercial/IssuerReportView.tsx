import {
  changeLabel,
  type IssuerReport,
  openedLabel,
  type Ranking,
  recommendation,
  reportTitle,
  type Total,
  totalLabel,
  weekdayRanking,
} from "../../lib/issuerReports";
import { chileToday, formatDay } from "../../lib/commercialContracts";

function Stat({ label, value, previous }: { label: string; value: Total; previous?: Total }) {
  const change = changeLabel(value, previous);
  return (
    <div className="rounded-md bg-stone-100 p-4">
      <dt className="text-sm text-stone-600">{label}</dt>
      <dd className={typeof value === "number" ? "text-2xl font-semibold text-stone-900" : "mt-1 text-sm text-stone-700"}>
        {totalLabel(value)}
      </dd>
      {change && <dd className="text-xs text-stone-600">{change}</dd>}
    </div>
  );
}

function Bars({ title, rows, empty }: { title: string; rows: Ranking; empty: string }) {
  const max = Math.max(...rows.map((row) => row.views), 1);
  return (
    <section className="break-inside-avoid">
      <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
      {rows.length === 0 ? <p className="mt-2 text-sm text-stone-600">{empty}</p> : (
        <ul className="mt-2 flex flex-col gap-2">
          {rows.map((row) => (
            <li className="grid grid-cols-[8rem_1fr_3.5rem] items-center gap-3 text-sm" key={row.name}>
              <span className="truncate text-stone-700 print:whitespace-normal" title={row.name}>{row.name}</span>
              <span className="h-3 rounded-sm bg-teal-700 print:[print-color-adjust:exact]" style={{ width: `${(row.views / max) * 100}%` }} />
              <span className="text-right tabular-nums text-stone-900">{row.views.toLocaleString("es-CL")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const FEW_DATA = "No hay suficientes personas para mostrarlo.";

export function IssuerReportView({ report, previous, logoUrl }: {
  report: IssuerReport;
  previous?: IssuerReport;
  logoUrl?: string;
}) {
  const { metrics } = report;
  const detailed = report.level === "detailed";
  // El mes anterior sólo se compara en el detallado, como en la propuesta.
  const before = detailed ? previous?.metrics : undefined;
  const perPerson = metrics.views_per_person;
  const advice = recommendation(metrics.weekdays);

  return (
    <article className="flex flex-col gap-6 rounded-md border border-stone-200 bg-white p-6 print:border-0 print:p-0">
      <header className="flex items-center gap-4">
        {logoUrl && <img alt="" className="h-14 w-14 rounded-md object-contain" src={logoUrl} />}
        <div>
          <h2 className="text-lg font-semibold text-stone-900">{reportTitle(report.month)}</h2>
          <p className="text-sm text-stone-600">{report.issuers?.name ?? "Sin nombre"}</p>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4 print:grid-cols-4">
        <Stat label="Personas que seleccionaron el emisor" previous={before?.people} value={metrics.people} />
        <Stat label="Descuentos vistos" previous={before?.views} value={metrics.views} />
        <Stat label="Toques en el banner" previous={before?.banner_taps} value={metrics.banner_taps} />
        <Stat label="Cómo llegar" previous={before?.directions} value={metrics.directions} />
      </dl>

      {detailed && (
        <section>
          <h3 className="text-sm font-semibold text-stone-900">Campañas</h3>
          {!metrics.campaigns?.length ? <p className="mt-2 text-sm text-stone-600">Sin campañas este mes.</p> : (
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-left text-stone-600">
                  <th className="py-2 font-medium">Campaña</th>
                  <th className="py-2 text-right font-medium">Enviadas</th>
                  <th className="py-2 text-right font-medium">Abiertas</th>
                  <th className="py-2 text-right font-medium">Vieron un descuento</th>
                  <th className="py-2 text-right font-medium">Cómo llegar</th>
                </tr>
              </thead>
              <tbody>
                {metrics.campaigns.map((campaign) => (
                  <tr className="border-b border-stone-100 text-stone-900" key={`${campaign.date} ${campaign.name}`}>
                    <td className="py-2">{campaign.name}, {formatDay(campaign.date)}</td>
                    <td className="py-2 text-right tabular-nums">{totalLabel(campaign.sent)}</td>
                    <td className="py-2 text-right tabular-nums">{openedLabel(campaign.opened, campaign.sent)}</td>
                    <td className="py-2 text-right tabular-nums">{totalLabel(campaign.viewed)}</td>
                    <td className="py-2 text-right tabular-nums">{totalLabel(campaign.directions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      <div className={detailed ? "grid gap-6 md:grid-cols-2 print:grid-cols-2" : ""}>
        <Bars empty={FEW_DATA} rows={metrics.top_merchants} title="Comercios más vistos" />
        {detailed && (
          <>
            <Bars empty={FEW_DATA} rows={metrics.communes ?? []} title="Descuentos vistos por comuna" />
            <Bars
              empty={FEW_DATA}
              rows={metrics.weekdays ? weekdayRanking(metrics.weekdays) : []}
              title="Descuentos vistos por día"
            />
            <section>
              <h3 className="text-sm font-semibold text-stone-900">Vistas por persona</h3>
              <p className="mt-2 text-sm text-stone-700">
                {perPerson
                  ? `${perPerson.issuer.toLocaleString("es-CL")} en ${report.issuers?.name ?? "el emisor"}${
                    perPerson.average === null ? "" : `. El promedio en Pato es ${perPerson.average.toLocaleString("es-CL")}`}.`
                  : FEW_DATA}
              </p>
            </section>
          </>
        )}
      </div>

      {detailed && advice && (
        <section>
          <h3 className="text-sm font-semibold text-stone-900">Recomendación del mes</h3>
          <p className="mt-1 text-sm text-stone-700">{advice}</p>
        </section>
      )}

      <footer className="border-t border-stone-200 pt-3 text-xs text-stone-600">
        Sólo totales, sin datos de personas. Personas que seleccionaron el emisor en la app: al{" "}
        {formatDay(chileToday(new Date(report.generated_at)))}.
        {detailed && metrics.campaigns?.length
          ? " Vieron un descuento y Cómo llegar: personas que lo hicieron en las 24 horas siguientes a abrir la notificación."
          : ""}
      </footer>
    </article>
  );
}
