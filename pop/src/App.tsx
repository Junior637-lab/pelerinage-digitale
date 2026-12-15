import { lazy, Suspense, useState, type ReactNode } from "react";
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { AppProvider, useApp } from "./AppContext";
import "./react.css";

const HomePage = lazy(() => import("./Screens").then((pages) => ({ default: pages.HomePage })));
const PilgrimagesPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.PilgrimagesPage })));
const HistoryPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.HistoryPage })));
const HelpPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.HelpPage })));
const AuthPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AuthPage })));
const RegistrationPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.RegistrationPage })));
const TrackingPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.TrackingPage })));
const MySpacePage = lazy(() => import("./Screens").then((pages) => ({ default: pages.MySpacePage })));
const ProfilePage = lazy(() => import("./Screens").then((pages) => ({ default: pages.ProfilePage })));
const AdminHomePage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminHomePage })));
const AdminRegistrationsPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminRegistrationsPage })));
const AdminPaymentsPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminPaymentsPage })));
const AdminTeamPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminTeamPage })));
const AdminSettingsPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminSettingsPage })));
const AdminExportsPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminExportsPage })));
const AdminAnalyticsPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminAnalyticsPage })));
const AdminStructurePage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminStructurePage })));
const AdminTransportPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminTransportPage })));
const AdminExchangesPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminExchangesPage })));

function AppLayout() {
  const { user, authLoading, publicConfigMessage, signOut } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState("");

  async function logOut() {
    setError("");
    try {
      await signOut();
      setMenuOpen(false);
      navigate("/");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La déconnexion a échoué.");
    }
  }

  const isManager = user?.role === "admin" || user?.role === "paroisse";
  const title = location.pathname.startsWith("/admin")
    ? user?.role === "admin" ? "Administration" : "Espace paroissial"
    : location.pathname === "/inscription" ? "Inscription"
    : location.pathname === "/suivi" ? "Suivi de dossier"
    : location.pathname === "/connexion" ? "Connexion"
    : location.pathname === "/pelerinages" ? "Pèlerinages"
    : location.pathname === "/historique" ? "Découvrir"
    : location.pathname === "/aide" ? "Aide"
    : location.pathname === "/espace" ? "Espace pèlerin"
    : location.pathname === "/profil" ? "Mon profil"
    : "Accueil";

  return (
    <div className="react-app">
      <header className="react-header">
        <div className="react-header-brand">
          <Link className="react-logo" to="/" aria-label="Pèlerinages Digital — accueil">✝</Link>
          <div><span className="react-eyebrow">PLATEFORME DES PÈLERINAGES</span><b>Pèlerinages Digital</b></div>
        </div>
        <button className="react-menu-toggle" aria-label="Ouvrir le menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>☰</button>
        <nav className={menuOpen ? "react-nav open" : "react-nav"} aria-label="Navigation principale">
          <Link className={location.pathname === "/" ? "active" : ""} to="/" onClick={() => setMenuOpen(false)}>Accueil</Link>
          <Link className={location.pathname === "/pelerinages" ? "active" : ""} to="/pelerinages" onClick={() => setMenuOpen(false)}>Pèlerinages</Link>
          <Link className={location.pathname === "/historique" ? "active" : ""} to="/historique" onClick={() => setMenuOpen(false)}>Découvrir</Link>
          <Link className={location.pathname === "/inscription" ? "active" : ""} to="/inscription" onClick={() => setMenuOpen(false)}>S’inscrire</Link>
          <Link className={location.pathname === "/suivi" ? "active" : ""} to="/suivi" onClick={() => setMenuOpen(false)}>Mon suivi</Link>
          <Link className={location.pathname === "/aide" ? "active" : ""} to="/aide" onClick={() => setMenuOpen(false)}>Aide</Link>
          {user?.role === "pelerin" && <Link to="/espace" onClick={() => setMenuOpen(false)}>Mon espace</Link>}
          {user && <Link to="/profil" onClick={() => setMenuOpen(false)}>Mon profil</Link>}
          {isManager && <Link to="/admin" onClick={() => setMenuOpen(false)}>Gestion</Link>}
          {!user ? <Link className="react-nav-cta" to="/connexion" onClick={() => setMenuOpen(false)}>Connexion</Link> : (
            <button type="button" className="react-nav-account" onClick={() => void logOut()}>Déconnexion</button>
          )}
        </nav>
      </header>
      {error && <div className="react-global-error" role="alert">{error}</div>}
      <div className="react-topline">
        <span>{title}</span>
        {user && <span>{user.nom} · {user.role === "admin" ? "Administrateur" : user.role === "paroisse" ? "Responsable paroissial" : "Pèlerin"}</span>}
        {!user && authLoading && <span>Vérification de la session…</span>}
      </div>
      {publicConfigMessage && <div className="react-global-warning" role="status">{publicConfigMessage}</div>}
      <main className="react-main">
        <Suspense fallback={<div className="react-loading" role="status">Chargement de l’écran…</div>}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/pelerinages" element={<PilgrimagesPage />} />
            <Route path="/historique" element={<HistoryPage />} />
            <Route path="/aide" element={<HelpPage />} />
            <Route path="/connexion" element={<AuthPage />} />
            <Route path="/inscription" element={<ProtectedRoute roles={["pelerin"]}><RegistrationPage /></ProtectedRoute>} />
            <Route path="/suivi" element={<TrackingPage />} />
            <Route path="/espace" element={<ProtectedRoute roles={["pelerin"]}><MySpacePage /></ProtectedRoute>} />
            <Route path="/profil" element={<ProtectedRoute roles={["admin", "paroisse", "pelerin"]}><ProfilePage /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminHomePage /></ProtectedRoute>} />
            <Route path="/admin/inscriptions" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminRegistrationsPage /></ProtectedRoute>} />
            <Route path="/admin/paiements" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminPaymentsPage /></ProtectedRoute>} />
            <Route path="/admin/equipe" element={<ProtectedRoute roles={["admin"]}><AdminTeamPage /></ProtectedRoute>} />
            <Route path="/admin/documents" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminExportsPage /></ProtectedRoute>} />
            <Route path="/admin/statistiques" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminAnalyticsPage /></ProtectedRoute>} />
            <Route path="/admin/structure" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminStructurePage /></ProtectedRoute>} />
            <Route path="/admin/transport" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminTransportPage /></ProtectedRoute>} />
            <Route path="/admin/echanges" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminExchangesPage /></ProtectedRoute>} />
            <Route path="/admin/reglages" element={<ProtectedRoute roles={["admin"]}><AdminSettingsPage /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
      <footer className="react-footer">
        <span>Pèlerinages Digital · Diocèse de Ziguinchor &amp; Casamance</span>
        <span>Vos démarches sont traitées avec les services autorisés.</span>
      </footer>
    </div>
  );
}

function ProtectedRoute({ roles, children }: { roles: Array<"admin" | "paroisse" | "pelerin">; children: ReactNode }) {
  const { user, authLoading } = useApp();
  const location = useLocation();
  if (authLoading) return <div className="react-loading" role="status">Vérification de votre accès…</div>;
  if (!user) return <Navigate to="/connexion" state={{ from: location }} replace />;
  if (!roles.includes(user.role)) return <Navigate to={user.role === "pelerin" ? "/espace" : "/admin"} replace />;
  return children;
}

export function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppLayout />
      </AppProvider>
    </BrowserRouter>
  );
}
