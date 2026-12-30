import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { Layout } from "./components/Layout";
import { Login } from "./pages/Login";
import { OAuthConsent } from "./pages/OAuthConsent";
import { BenefitsList } from "./pages/BenefitsList";
import { BenefitEdit } from "./pages/BenefitEdit";
import { Merchants } from "./pages/Merchants";
import { Clasificacion } from "./pages/Clasificacion";
import { Operaciones } from "./pages/Operaciones";
import { Feedback } from "./pages/Feedback";
import { AppFeedback } from "./pages/AppFeedback";
import { Inicio } from "./pages/Inicio";
import { Metricas } from "./pages/Metricas";
import { Logs } from "./pages/Logs";
import { Notificaciones } from "./pages/Notificaciones";
import { Campanas } from "./pages/Campanas";
import { Contratos } from "./pages/Contratos";
import { Reportes } from "./pages/Reportes";
import { SaludBeneficios } from "./pages/SaludBeneficios";

export default function App() {
  return (
    <BrowserRouter basename="/patoapp-backoffice">
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/oauth/consent" element={<OAuthConsent />} />
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate replace to="/inicio" />} />
          <Route path="/inicio" element={<Inicio />} />
          <Route path="/clasificacion" element={<Clasificacion />} />
          <Route path="/benefits" element={<BenefitsList />} />
          <Route path="/benefits/new" element={<BenefitEdit />} />
          <Route path="/benefits/:id" element={<BenefitEdit />} />
          <Route path="/merchants" element={<Merchants />} />
          <Route path="/operaciones" element={<Operaciones />} />
          <Route path="/feedback" element={<Feedback />} />
          <Route path="/app-feedback" element={<AppFeedback />} />
          <Route path="/metricas" element={<Metricas />} />
          <Route path="/logs" element={<Logs />} />
          <Route path="/salud-beneficios" element={<SaludBeneficios />} />
          <Route path="/notificaciones" element={<Notificaciones />} />
          <Route path="/campanas" element={<Campanas />} />
          <Route path="/contratos" element={<Contratos />} />
          <Route path="/reportes" element={<Reportes />} />
          <Route path="/scrapers" element={<Navigate replace to="/operaciones" />} />
          <Route path="/pipeline" element={<Navigate replace to="/operaciones" />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
