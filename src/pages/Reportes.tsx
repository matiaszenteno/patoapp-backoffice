import { useEffect, useState } from "react";
import { IssuerReportView } from "../components/commercial/IssuerReportView";
import { monthLabel, shiftMonth } from "../lib/commercialCampaigns";
import { chileToday } from "../lib/commercialContracts";
import { type IssuerReport, missingReports, parseReports, REPORT_LEVEL_LABELS } from "../lib/issuerReports";
import { selectCls } from "../lib/styles";
import { supabase } from "../lib/supabase";

type ReportContract = {
  issuer_id: string;
  issuers: { name: string } | null;
  commercial_plans: { report_level: string } | null;
  logo: { public_url: string } | null;
};
type MonthData = { reports: IssuerReport[]; previous: IssuerReport[]; contracts: ReportContract[] };

async function loadMonth(month: string): Promise<MonthData> {
  const first = `${month}-01`;
  const next = `${shiftMonth(month, 1)}-01`;
  const before = `${shiftMonth(month, -1)}-01`;
  const [reportResult, contractResult] = await Promise.all([
    supabase
      .from("issuer_monthly_reports")
      .select("issuer_id, month, level, generated_at, metrics, issuers(name)")
      .in("month", [first, before]),
    supabase
      .from("commercial_contracts")
      .select("issuer_id, issuers(name), commercial_plans(report_level), logo:campaign_assets!commercial_contracts_logo_asset_id_fkey(public_url)")
      .eq("party_type", "issuer")
      .eq("status", "active")
      .lt("starts_on", next)
      .or(`ends_on.is.null,ends_on.gte.${first}`)
      .returns<ReportContract[]>(),
  ]);
  const error = reportResult.error ?? contractResult.error;
  if (error) throw new Error(error.message);
  const reports = parseReports(reportResult.data)
    .sort((a, b) => (a.issuers?.name ?? "").localeCompare(b.issuers?.name ?? "", "es"));
  return {
    reports: reports.filter((report) => report.month === first),
    previous: reports.filter((report) => report.month === before),
    contracts: contractResult.data ?? [],
  };
}

export function Reportes() {
  const lastMonth = shiftMonth(chileToday().slice(0, 7), -1);
  const [month, setMonth] = useState(lastMonth);
  const [issuerId, setIssuerId] = useState("");
  const [data, setData] = useState<MonthData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setData(null);
    setErrorMsg(null);
    loadMonth(month)
      .then((loaded) => active && setData(loaded))
      .catch((error: Error) => active && setErrorMsg(`No se pudieron cargar los reportes: ${error.message}`));
    return () => {
      active = false;
    };
  }, [month]);

  const report = data?.reports.find((item) => item.issuer_id === issuerId) ?? data?.reports[0];
  const missing = data ? missingReports(data.contracts, data.reports) : [];
  const buttonCls = "rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100 disabled:opacity-50";

  return (
    <div className="h-full overflow-y-auto print:h-auto print:overflow-visible">
      <div className="mx-auto flex max-w-5xl flex-col gap-5 px-6 py-8 print:max-w-none print:p-0">
        <div className="print:hidden">
          <h1 className="text-xl font-bold text-stone-900">Reportes</h1>
          <p className="mt-0.5 text-sm text-stone-500">
            Resultados del mes para emisores con plan Estratégico o Preferente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <button className={buttonCls} onClick={() => setMonth(shiftMonth(month, -1))} type="button">Mes anterior</button>
          <span className="text-sm font-semibold text-stone-900">{monthLabel(month)}</span>
          <button className={buttonCls} disabled={month >= lastMonth} onClick={() => setMonth(shiftMonth(month, 1))} type="button">
            Mes siguiente
          </button>
          {report && data && (
            <>
              <select
                aria-label="Emisor"
                className={selectCls}
                onChange={(event) => setIssuerId(event.target.value)}
                value={report.issuer_id}
              >
                {data.reports.map((item) => (
                  <option key={item.issuer_id} value={item.issuer_id}>
                    {item.issuers?.name ?? "Sin nombre"}, {REPORT_LEVEL_LABELS[item.level].toLowerCase()}
                  </option>
                ))}
              </select>
              <button
                className="ml-auto rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
                onClick={() => window.print()}
                type="button"
              >
                Imprimir o guardar PDF
              </button>
            </>
          )}
        </div>

        {errorMsg && <p className="text-sm text-red-600" role="alert">{errorMsg}</p>}
        {!data && !errorMsg && <p className="text-sm text-stone-500">Cargando reportes...</p>}
        {data && missing.length > 0 && (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 print:hidden" role="status">
            Sin reporte calculado este mes: {missing.join(", ")}. Se calcula con el workflow
            run-issuer-reports de patoapp-scrapers, desde el día 3 del mes siguiente.
          </p>
        )}
        {data && data.reports.length === 0 && missing.length === 0 && (
          <p className="text-sm text-stone-500">Ningún emisor tuvo un plan con reporte este mes.</p>
        )}
        {report && (
          <IssuerReportView
            logoUrl={data?.contracts.find((contract) => contract.issuer_id === report.issuer_id)?.logo?.public_url}
            previous={data?.previous.find((item) => item.issuer_id === report.issuer_id)}
            report={report}
          />
        )}
      </div>
    </div>
  );
}
