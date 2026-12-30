import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { PILGRIMAGES, resolvePilgrimageKey, type PilgrimageKey, type UserRole } from "./domain";
import { AppProvider, useApp } from "./AppContext";
import { readTheme, writeTheme } from "./storage";
import logoUrl from "../assets/logo.png";
import "./react.css";

type ThemeChoice = "auto" | "light" | "dark";

function resolveTheme(choice: ThemeChoice): "light" | "dark" {
  if (choice === "light" || choice === "dark") return choice;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function hexMix(hex: string, toWhite: boolean, amount: number): string {
  const num = parseInt(hex.slice(1), 16);
  const target = toWhite ? 255 : 0;
  const ch = (shift: number) => {
    const val = (num >> shift) & 255;
    return Math.round(val + (target - val) * amount).toString(16).padStart(2, "0");
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

function applyPilgrimageTheme(pel: PilgrimageKey, effectiveTheme: "light" | "dark") {
  const config = PILGRIMAGES[pel] || PILGRIMAGES.POPENGUINE;
  const root = document.documentElement;
  root.style.setProperty("--pel1", config.hex);
  root.style.setProperty("--pel1d", hexMix(config.hex, true, 0.45));
  root.style.setProperty("--pelg", config.accent);
  root.style.setProperty("--g1", hexMix(config.hex, false, 0.1));
  root.style.setProperty("--g2", hexMix(config.hex, false, 0.45));
  root.style.setProperty("--g3", hexMix(config.hex, false, 0.68));
  root.style.setProperty("--btn-bg", config.hex);
  root.setAttribute("data-pel", pel);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", effectiveTheme === "dark" ? "#0a1424" : config.hex);
}

function applyTheme(choice: ThemeChoice) {
  if (choice === "light" || choice === "dark") {
    document.documentElement.setAttribute("data-theme", choice);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
}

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
const AdminPaymentsPage = lazy(() => import("./pages/AdminPayments").then((pages) => ({ default: pages.AdminPaymentsPage })));
const AdminTeamPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminTeamPage })));
const AdminExportsPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminExportsPage })));
const AdminAnalyticsPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminAnalyticsPage })));

const AdminTransportPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminTransportPage })));
const AdminExchangesPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminExchangesPage })));
const AdminInvitationsPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminInvitationsPage })));
const AdminPilgrimageAvailabilityPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminPilgrimageAvailabilityPage })));
const AdminAuditPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminAuditPage })));
const CebInvitationPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.CebInvitationPage })));
const AdminBadgesPage = lazy(() => import("./Screens").then((pages) => ({ default: pages.AdminBadgesPage })));

const PelerinDashboardPage = lazy(() => import("./pages/PelerinSpace").then((m) => ({ default: m.PelerinDashboardPage })));
const PelerinBadgePage = lazy(() => import("./pages/PelerinSpace").then((m) => ({ default: m.PelerinBadgePage })));
const PelerinProfilePage = lazy(() => import("./pages/PelerinSpace").then((m) => ({ default: m.PelerinProfilePage })));
const PelerinRegistrationPage = lazy(() => import("./pages/PelerinSpace").then((m) => ({ default: m.PelerinRegistrationPage })));

const ResponsableActivationPage = lazy(() => import("./pages/ResponsableSpace").then((m) => ({ default: m.ResponsableActivationPage })));
const ResponsableDashboardPage = lazy(() => import("./pages/ResponsableSpace").then((m) => ({ default: m.ResponsableDashboardPage })));
const ResponsablePilgrimsPage = lazy(() => import("./pages/ResponsableSpace").then((m) => ({ default: m.ResponsablePilgrimsPage })));
const ResponsableExportsPage = lazy(() => import("./pages/ResponsableSpace").then((m) => ({ default: m.ResponsableExportsPage })));

const AdminDashboardPage = lazy(() => import("./pages/AdminSpace").then((m) => ({ default: m.AdminDashboardPage })));
const AdminCampaignsPage = lazy(() => import("./pages/AdminSpace").then((m) => ({ default: m.AdminCampaignsPage })));
const AdminResponsablesPage = lazy(() => import("./pages/AdminSpace").then((m) => ({ default: m.AdminResponsablesPage })));
const AdminCebsPage = lazy(() => import("./pages/AdminSpace").then((m) => ({ default: m.AdminCebsPage })));
const AdminGlobalPilgrimsPage = lazy(() => import("./pages/AdminSpace").then((m) => ({ default: m.AdminGlobalPilgrimsPage })));

function AppLayout() {
  const { user, authLoading, publicConfigMessage, activeCampaign, publishedEdition, signOut } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeChoice>(() => {
    const saved = readTheme();
    return saved === "light" || saved === "dark" ? saved : "auto";
  });
  const [effectiveTheme, setEffectiveTheme] = useState<"light" | "dark">(() => {
    const saved = readTheme();
    return resolveTheme(saved === "light" || saved === "dark" ? saved : "auto");
  });
  const [error, setError] = useState("");
  const isAdminSpace = location.pathname.startsWith("/admin") && (user?.role === "admin" || user?.role === "paroisse");
  const isResponsableSpace = location.pathname.startsWith("/responsable") && user?.role === "responsable_ceb" && user.status === "active";
  const isManagement = isAdminSpace || isResponsableSpace;

  useEffect(() => {
    applyTheme(theme);
    writeTheme(theme);
    setEffectiveTheme(resolveTheme(theme));
    if (theme !== "auto" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      applyTheme("auto");
      setEffectiveTheme(mq.matches ? "dark" : "light");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  useEffect(() => {
    const queryPel = (new URLSearchParams(location.search).get("pel") || "").toUpperCase();
    const resolvedPel: PilgrimageKey =
      queryPel && Object.prototype.hasOwnProperty.call(PILGRIMAGES, queryPel)
        ? (queryPel as PilgrimageKey)
        : (activeCampaign
          ? resolvePilgrimageKey(activeCampaign.pel, activeCampaign.title)
          : (publishedEdition?.pel || "POPENGUINE"));
    applyPilgrimageTheme(resolvedPel, effectiveTheme);
  }, [location.search, activeCampaign?.pel, publishedEdition?.pel, effectiveTheme]);

  function toggleLightDark() {
    setTheme(effectiveTheme === "dark" ? "light" : "dark");
  }

  useEffect(() => {
    setMenuOpen(false);
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen && !sidebarOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        setSidebarOpen(false);
      }
    };
    const onResize = () => {
      if (window.innerWidth > 860) setSidebarOpen(false);
      if (window.innerWidth > 960) setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [menuOpen, sidebarOpen]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [sidebarOpen]);

  async function logOut() {
    setError("");
    try {
      await signOut();
      setMenuOpen(false);
      setSidebarOpen(false);
      navigate("/");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La déconnexion a échoué.");
    }
  }

  const title = location.pathname.startsWith("/admin")
    ? user?.role === "admin" ? "Espace Administrateur" : "Espace paroissial"
    : location.pathname.startsWith("/responsable") ? "Espace Responsable"
    : location.pathname === "/pelerin/badge" ? "Mon badge"
    : location.pathname.startsWith("/pelerin") ? "Espace Pèlerin"
    : location.pathname === "/inscription" ? "Inscription"
    : location.pathname === "/suivi" ? "Suivi de dossier"
    : location.pathname === "/connexion" ? "Connexion"
    : location.pathname === "/pelerinages" ? "Pèlerinages"
    : location.pathname === "/historique" ? "Découvrir"
    : location.pathname === "/aide" ? "Aide"
    : location.pathname === "/espace" ? "Espace pèlerin"
    : location.pathname === "/profil" ? "Mon profil"
    : "Accueil";
  const routeContent = (
    <Suspense fallback={<div className="react-loading" role="status">Chargement de l’écran…</div>}>
      <Routes>
        <Route path="/" element={<PublicOnlyRoute><HomePage /></PublicOnlyRoute>} />
        <Route path="/pelerinages" element={<PublicOnlyRoute><PilgrimagesPage /></PublicOnlyRoute>} />
        <Route path="/historique" element={<PublicOnlyRoute><HistoryPage /></PublicOnlyRoute>} />
        <Route path="/aide" element={<PublicOnlyRoute><HelpPage /></PublicOnlyRoute>} />
        <Route path="/connexion" element={<AuthPage />} />
        <Route path="/invitation" element={<PublicOnlyRoute><CebInvitationPage /></PublicOnlyRoute>} />

        {/* Espace Pèlerin */}
        <Route path="/pelerin/dashboard" element={<ProtectedRoute roles={["pelerin"]}><PelerinDashboardPage /></ProtectedRoute>} />
        <Route path="/pelerin/badge" element={<ProtectedRoute roles={["pelerin"]}><PelerinBadgePage /></ProtectedRoute>} />
        <Route path="/pelerin/profil" element={<ProtectedRoute roles={["pelerin"]}><PelerinProfilePage /></ProtectedRoute>} />
        <Route path="/pelerin/inscription" element={<ProtectedRoute roles={["pelerin"]}><PelerinRegistrationPage /></ProtectedRoute>} />

        {/* Espace Responsable */}
        <Route path="/responsable/activation" element={<ProtectedRoute roles={["responsable_ceb"]} allowPending><ResponsableActivationPage /></ProtectedRoute>} />
        <Route path="/responsable/dashboard" element={<ProtectedRoute roles={["responsable_ceb"]}><ResponsableDashboardPage /></ProtectedRoute>} />
        <Route path="/responsable/pelerins" element={<ProtectedRoute roles={["responsable_ceb"]}><ResponsablePilgrimsPage /></ProtectedRoute>} />
        <Route path="/responsable/exports" element={<ProtectedRoute roles={["responsable_ceb"]}><ResponsableExportsPage /></ProtectedRoute>} />
        <Route path="/responsable" element={<Navigate to="/responsable/dashboard" replace />} />

        {/* Compatibilité anciennes routes pèlerin */}
        <Route path="/inscription" element={user?.role === "pelerin" ? <Navigate to="/pelerin/inscription" replace /> : <PublicOnlyRoute><ProtectedRoute roles={["pelerin"]}><RegistrationPage /></ProtectedRoute></PublicOnlyRoute>} />
        <Route path="/suivi" element={<ProtectedRoute roles={["pelerin"]}><TrackingPage /></ProtectedRoute>} />
        <Route path="/espace" element={user?.role === "pelerin" ? <Navigate to="/pelerin/dashboard" replace /> : <PublicOnlyRoute><ProtectedRoute roles={["pelerin"]}><MySpacePage /></ProtectedRoute></PublicOnlyRoute>} />
        <Route path="/profil" element={user?.role === "pelerin" ? <Navigate to="/pelerin/profil" replace /> : <PublicOnlyRoute><ProtectedRoute roles={["pelerin"]}><ProfilePage /></ProtectedRoute></PublicOnlyRoute>} />

        {/* Espace Administrateur */}
        <Route path="/admin/dashboard" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminDashboardPage /></ProtectedRoute>} />
        <Route path="/admin/campagnes" element={<ProtectedRoute roles={["admin"]}><AdminCampaignsPage /></ProtectedRoute>} />
        <Route path="/admin/responsables" element={<ProtectedRoute roles={["admin"]}><AdminResponsablesPage /></ProtectedRoute>} />
        <Route path="/admin/cebs" element={<ProtectedRoute roles={["admin"]}><AdminCebsPage /></ProtectedRoute>} />
        <Route path="/admin/pelerins" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminGlobalPilgrimsPage /></ProtectedRoute>} />
        <Route path="/admin" element={user?.role === "responsable_ceb" ? <Navigate to="/responsable/dashboard" replace /> : <ProtectedRoute roles={["admin", "paroisse"]}><AdminHomePage /></ProtectedRoute>} />
        <Route path="/admin/inscriptions" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminRegistrationsPage /></ProtectedRoute>} />
        <Route path="/admin/paiements" element={<ProtectedRoute roles={["admin"]}><AdminPaymentsPage /></ProtectedRoute>} />
        <Route path="/admin/equipe" element={<ProtectedRoute roles={["admin"]}><AdminTeamPage /></ProtectedRoute>} />
        <Route path="/admin/badges" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminBadgesPage /></ProtectedRoute>} />
        <Route path="/admin/documents" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminExportsPage /></ProtectedRoute>} />
        <Route path="/admin/statistiques" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminAnalyticsPage /></ProtectedRoute>} />
        <Route path="/admin/transport" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminTransportPage /></ProtectedRoute>} />
        <Route path="/admin/echanges" element={<ProtectedRoute roles={["admin", "paroisse"]}><AdminExchangesPage /></ProtectedRoute>} />
        <Route path="/admin/invitations" element={<ProtectedRoute roles={["admin"]}><AdminInvitationsPage /></ProtectedRoute>} />
        <Route path="/admin/disponibilite" element={<ProtectedRoute roles={["admin"]}><AdminPilgrimageAvailabilityPage /></ProtectedRoute>} />
        <Route path="/admin/reglages" element={<Navigate to="/admin/campagnes" replace />} />
        <Route path="/admin/journal" element={<ProtectedRoute roles={["admin"]}><AdminAuditPage /></ProtectedRoute>} />
        <Route path="*" element={<FallbackRoute />} />
      </Routes>
    </Suspense>
  );
  const managementLinks: Array<[string, string]> = user?.role === "admin" ? [
    ["/admin/dashboard", "Tableau de bord"],
    ["/admin/campagnes", "Campagnes de pèlerinage"],
    ["/admin/responsables", "Responsables"],
    ["/admin/cebs", "Gestion des CEB"],
    ["/admin/pelerins", "Pèlerins & exports"],
    ["/admin/badges", "Badges des pèlerins"],
    ["/admin/paiements", "Paiements & caisse"],
    ["/admin/equipe", "Comptes utilisateurs"],
    ["/admin/journal", "Journal d’audit"],
  ] : user?.role === "responsable_ceb" ? [
    ["/responsable/dashboard", "Tableau de bord Responsable"],
    ["/responsable/pelerins", "Pèlerins & paiements"],
    ["/responsable/exports", "Télécharger les listes"],
  ] : [
    ["/admin/dashboard", "Tableau de bord"],
    ["/admin/pelerins", "Pèlerins"],
    ["/admin/badges", "Badges des pèlerins"],
    ["/admin/statistiques", "Statistiques"],
  ];

  return (
    <div className="react-app">
      <header className="react-header">
        <div className="react-header-brand">
          <Link className="react-logo" to={user ? homeForUser(user) : "/"} aria-label="Pèlerinages Digital — accueil">
            <img src={logoUrl} alt="Logo Pèlerinages Digital" />
          </Link>
          <div><span className="react-eyebrow">PLATEFORME DES PÈLERINAGES</span><b>Pèlerinages Digital</b></div>
        </div>
        <div className="react-header-actions">
          <button
            type="button"
            className="react-theme-toggle"
            aria-label={effectiveTheme === "dark" ? "Passer au thème clair" : "Passer au thème sombre"}
            title={effectiveTheme === "dark" ? "Thème clair" : "Thème sombre"}
            onClick={toggleLightDark}
          >
            <span aria-hidden="true">{effectiveTheme === "dark" ? "☀" : "☾"}</span>
            <span className="react-theme-toggle-label">{effectiveTheme === "dark" ? "Clair" : "Sombre"}</span>
          </button>
          {isManagement ? (
            <button
              type="button"
              className="react-menu-toggle"
              aria-label={sidebarOpen ? "Fermer le menu de l’espace" : "Ouvrir le menu de l’espace"}
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen((open) => !open)}
            >
              {sidebarOpen ? "✕" : "☰"}
            </button>
          ) : <>
            <button
              type="button"
              className="react-menu-toggle"
              aria-label={menuOpen ? "Fermer le menu" : "Ouvrir le menu"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? "✕" : "☰"}
            </button>
            <nav className={menuOpen ? "react-nav open" : "react-nav"} aria-label="Navigation principale">
              <Link className={location.pathname === "/" ? "active" : ""} to="/" onClick={() => setMenuOpen(false)}>Accueil</Link>
              <Link className={location.pathname === "/pelerinages" ? "active" : ""} to="/pelerinages" onClick={() => setMenuOpen(false)}>Pèlerinages</Link>
              <Link className={location.pathname === "/historique" ? "active" : ""} to="/historique" onClick={() => setMenuOpen(false)}>Découvrir</Link>
              <Link className={location.pathname === "/inscription" ? "active" : ""} to={user?.role === "pelerin" ? "/pelerin/inscription" : "/inscription"} onClick={() => setMenuOpen(false)}>S’inscrire</Link>
              {user?.role === "pelerin" && <Link className={location.pathname === "/suivi" || location.pathname === "/pelerin/dashboard" ? "active" : ""} to="/pelerin/dashboard" onClick={() => setMenuOpen(false)}>Mon suivi</Link>}
              {user?.role === "pelerin" && <Link className={location.pathname === "/pelerin/badge" ? "active" : ""} to="/pelerin/badge" onClick={() => setMenuOpen(false)}>Mon badge</Link>}
              <Link className={location.pathname === "/aide" ? "active" : ""} to="/aide" onClick={() => setMenuOpen(false)}>Aide</Link>
              {user?.role === "pelerin" && <Link className={location.pathname === "/pelerin/profil" ? "active" : ""} to="/pelerin/profil" onClick={() => setMenuOpen(false)}>Mon profil</Link>}
              {user?.role === "responsable_ceb" && <Link to={user.status === "pending" ? "/responsable/activation" : "/responsable/dashboard"} onClick={() => setMenuOpen(false)}>Espace Responsable</Link>}
              {(user?.role === "admin" || user?.role === "paroisse") && <Link to="/admin/dashboard" onClick={() => setMenuOpen(false)}>Administration</Link>}
              {!user ? <Link className="react-nav-cta" to="/connexion" onClick={() => setMenuOpen(false)}>Connexion</Link> : (
                <button type="button" className="react-nav-account" onClick={() => void logOut()}>Déconnexion</button>
              )}
            </nav>
          </>}
        </div>
      </header>
      {error && <div className="react-global-error" role="alert">{error}</div>}
      <div className="react-topline">
        <div className="react-topline-left">
          <span className="react-topline-dot" aria-hidden="true" />
          <span className="react-topline-title">{title}</span>
          {user?.role === "responsable_ceb" && user.cebNames && user.cebNames.length > 0 && (
            <span className="react-topline-scope">{user.cebNames.join(", ")}</span>
          )}
        </div>
        {user ? (
          <span className="react-topline-role">
            {user.role === "admin"
              ? "Administrateur"
              : user.role === "paroisse"
                ? "Responsable paroissial"
                : user.role === "responsable_ceb"
                  ? "Responsable"
                  : "Pèlerin"}
          </span>
        ) : authLoading ? (
          <span className="react-topline-loading">Vérification de la session…</span>
        ) : (
          <span className="react-topline-scope">Diocèse de Ziguinchor · Casamance</span>
        )}
      </div>
      {publicConfigMessage && <div className="react-global-warning" role="status">{publicConfigMessage}</div>}
      {isManagement ? (
        <div className="react-management-layout">
          {sidebarOpen && (
            <button
              type="button"
              className="react-sidebar-backdrop"
              aria-label="Fermer le menu"
              onClick={() => setSidebarOpen(false)}
            />
          )}
          <aside className={sidebarOpen ? "react-management-sidebar open" : "react-management-sidebar"}>
            <div className="react-management-head">
              <span className="react-management-label">
                {user?.role === "admin"
                  ? "ESPACE ADMINISTRATEUR"
                  : user?.role === "responsable_ceb"
                    ? "ESPACE RESPONSABLE"
                    : user?.role === "pelerin"
                      ? "ESPACE PÈLERIN"
                      : "ESPACE PAROISSIAL"}
              </span>
              <button
                type="button"
                className="react-sidebar-close"
                aria-label="Fermer le menu"
                onClick={() => setSidebarOpen(false)}
              >
                ✕
              </button>
            </div>
            <nav aria-label="Navigation de l’espace">
              {managementLinks.map(([href, label]) => (
                <Link
                  key={href}
                  className={location.pathname === href ? "active" : ""}
                  to={href}
                  onClick={() => setSidebarOpen(false)}
                >{label}</Link>
              ))}
            </nav>
            <div className="react-management-footer">
              <div className="react-theme-switch" role="group" aria-label="Thème d’affichage">
                <button type="button" className={theme === "light" ? "active" : ""} onClick={() => setTheme("light")}>☀ Clair</button>
                <button type="button" className={theme === "dark" ? "active" : ""} onClick={() => setTheme("dark")}>☾ Sombre</button>
                <button type="button" className={theme === "auto" ? "active" : ""} onClick={() => setTheme("auto")}>Auto</button>
              </div>
              {user?.role === "pelerin" && <Link className="react-management-site-link" to="/" onClick={() => setSidebarOpen(false)}>Accueil / Explications du site</Link>}
              <button type="button" className="react-management-logout" onClick={() => void logOut()}>Déconnexion</button>
            </div>
          </aside>
          <main className="react-main react-management-main">{routeContent}</main>
        </div>
      ) : <main className="react-main">{routeContent}</main>}
      <footer className="react-footer">
        <span>Pèlerinages Digital · Diocèse de Ziguinchor &amp; Casamance</span>
        <span>Vos démarches sont traitées avec les services autorisés.</span>
      </footer>
    </div>
  );
}

function homeForUser(user: { role: UserRole; status?: string }): string {
  if (user.role === "pelerin") return "/";
  if (user.role === "responsable_ceb") {
    return user.status === "pending" ? "/responsable/activation" : "/responsable/dashboard";
  }
  return "/admin/dashboard";
}

function FallbackRoute() {
  const { user, authLoading, authMessage } = useApp();
  if (authLoading) {
    return <div className="react-loading" role="status">Finalisation de la connexion…</div>;
  }
  if (user) return <Navigate to={homeForUser(user)} replace />;
  if (authMessage) return <Navigate to="/connexion" replace />;
  return <Navigate to="/" replace />;
}

function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { user, authLoading } = useApp();
  if (authLoading) return <div className="react-loading" role="status">Vérification de votre accès…</div>;
  if (user && (user.role === "admin" || user.role === "paroisse" || user.role === "responsable_ceb")) {
    return <Navigate to={homeForUser(user)} replace />;
  }
  return children;
}

function ProtectedRoute({ roles, allowPending = false, children }: { roles: UserRole[]; allowPending?: boolean; children: ReactNode }) {
  const { user, authLoading } = useApp();
  const location = useLocation();
  if (authLoading) return <div className="react-loading" role="status">Vérification de votre accès…</div>;
  if (!user) return <Navigate to="/connexion" state={{ from: location }} replace />;
  if (user.role === "responsable_ceb" && user.status === "pending" && !allowPending) {
    return <Navigate to="/responsable/activation" replace />;
  }
  if (!roles.includes(user.role)) {
    return <Navigate to={homeForUser(user)} replace />;
  }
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
