import {
  LayoutDashboard,
  CheckSquare,
  StickyNote,
  Presentation,
  Network,
  GitBranch,
  DollarSign,
  Link2,
  Settings,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  X,
  MoreHorizontal,
  type LucideIcon,
} from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { AppLayoutContext } from "@/contexts/AppLayoutContext";
import { Shortcuts } from "@/components/shortcuts/Shortcuts";
import { OrganizafyBrand } from "./OrganizafyBrand";
import "./app-shell.css";

interface NavItem {
  title: string;
  path: string;
  icon: LucideIcon;
  exact?: boolean;
}

interface NavSection {
  label?: string;
  items: NavItem[];
}

const navSections: NavSection[] = [
  {
    items: [
      { title: "Dashboard", path: "/", icon: LayoutDashboard, exact: true },
      { title: "Tarefas", path: "/tarefas", icon: CheckSquare },
      { title: "Notas", path: "/notas", icon: StickyNote },
      { title: "Slides", path: "/slides", icon: Presentation },
      { title: "Mapas Mentais", path: "/mapas", icon: Network },
    ],
  },
  {
    label: "Gestão",
    items: [
      { title: "Funis", path: "/funis", icon: GitBranch },
      { title: "Financeiro", path: "/financeiro", icon: DollarSign },
      { title: "Links", path: "/links", icon: Link2 },
    ],
  },
  {
    label: "Conta",
    items: [
      { title: "Configurações", path: "/config", icon: Settings },
    ],
  },
];

const allNavItems = navSections.flatMap((s) => s.items);

function isItemActive(item: NavItem, pathname: string) {
  if (item.exact) {
    return pathname === "/" || pathname === "";
  }
  return pathname === item.path || pathname.startsWith(`${item.path}/`);
}

function SideNav({
  collapsed,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const location = useLocation();

  return (
    <>
      {navSections.map((section, sectionIdx) => (
        <div key={section.label || sectionIdx} className="shell-nav-section">
          {section.label && !collapsed && (
            <p className="shell-nav-section-label">{section.label}</p>
          )}
          {section.label && collapsed && (
            <span className="shell-nav-section-rule" aria-hidden="true" />
          )}
          {section.items.map((item) => {
            const isActive = isItemActive(item, location.pathname);
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={onNavigate}
                title={item.title}
                aria-label={item.title}
                className={cn(
                  "shell-nav-link",
                  isActive && "is-active",
                  collapsed && "is-collapsed",
                )}
              >
                <span className="shell-nav-icon relative">
                  <item.icon className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
                </span>
                {!collapsed && (
                  <span className="shell-nav-label">
                    <span className="truncate">{item.title}</span>
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      ))}
    </>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileFocusMode, setMobileFocusMode] = useState(false);
  const desktopSidebarRef = useRef<HTMLElement>(null);
  const mobileMenuRef = useRef<HTMLElement>(null);
  const location = useLocation();
  const { signOut, user } = useAuth();

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!desktopSidebarOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (
        event.pointerType !== "mouse" &&
        event.target instanceof Node &&
        !desktopSidebarRef.current?.contains(event.target)
      ) {
        setDesktopSidebarOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [desktopSidebarOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    mobileMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenuOpen(false);
      if (event.key === "Tab") {
        const focusable = mobileMenuRef.current?.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), input:not([disabled])",
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
        if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
      previousFocus?.focus();
    };
  }, [mobileMenuOpen]);

  const layoutContext = useMemo(() => ({ setMobileFocusMode }), []);

  const metadataName = user?.user_metadata?.display_name;
  const displayName =
    (typeof metadataName === "string" && metadataName.trim()) ||
    user?.email?.split("@")[0] ||
    "Minha conta";

  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part: string) => part[0])
    .join("")
    .toUpperCase();

  const currentPage = useMemo(() => {
    const match = allNavItems.find((item) => isItemActive(item, location.pathname));
    return match?.title || "Dashboard";
  }, [location.pathname]);

  const mobilePrimaryItems = useMemo(
    () =>
      allNavItems.filter((item) =>
        ["/", "/tarefas", "/notas", "/slides"].includes(item.path),
      ),
    [],
  );

  return (
    <AppLayoutContext.Provider value={layoutContext}>
      <div
        className={cn(
          "workspace-shell min-h-[100dvh] min-w-0",
          desktopSidebarOpen && "shell-expanded",
          mobileFocusMode && "shell-mobile-focus",
        )}
      >
        <a href="#workspace-content" className="shell-skip-link">
          Ir para o conteúdo
        </a>

        {/* Desktop Sidebar */}
        <aside
          ref={desktopSidebarRef}
          id="desktop-workspace-menu"
          className="app-desktop-sidebar shell-rail hidden lg:flex"
          aria-label="Menu lateral"
          onMouseEnter={() => setDesktopSidebarOpen(true)}
          onMouseLeave={() => setDesktopSidebarOpen(false)}
        >
          <div className="shell-rail-top">
            <NavLink
              to="/"
              className="shell-brand"
              title="Organizafy · Dashboard"
              aria-label="Organizafy · Dashboard"
            >
              <OrganizafyBrand compact={!desktopSidebarOpen} />
            </NavLink>
            <button
              type="button"
              aria-label={
                desktopSidebarOpen ? "Recolher menu lateral" : "Expandir menu lateral"
              }
              aria-expanded={desktopSidebarOpen}
              aria-controls="desktop-workspace-menu"
              onClick={() => setDesktopSidebarOpen((open) => !open)}
              className={cn(
                "shell-icon-button shell-collapse-btn",
                !desktopSidebarOpen && "sr-only focus:not-sr-only",
              )}
              title={desktopSidebarOpen ? "Recolher menu" : "Expandir menu"}
            >
              {desktopSidebarOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </button>
          </div>

          <nav className="shell-rail-nav" aria-label="Menu principal">
            <SideNav collapsed={!desktopSidebarOpen} />
          </nav>

          <div className="shell-rail-footer">
            <NavLink
              to="/config"
              className={cn(
                "shell-rail-account",
                !desktopSidebarOpen && "is-collapsed",
              )}
              title={`${displayName} · Configurações`}
              aria-label="Perfil e configurações"
            >
              <span className="shell-avatar">{initials}</span>
              {desktopSidebarOpen && (
                <span className="shell-account-name">
                  {displayName}
                  <span>{user?.email || "Configurações"}</span>
                </span>
              )}
            </NavLink>
            <button
              type="button"
              onClick={signOut}
              className={cn(
                "shell-icon-button shell-rail-signout",
                !desktopSidebarOpen && "sr-only focus:not-sr-only",
              )}
              title="Sair da conta"
              aria-label="Sair da conta"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </aside>

        {/* Top Bar */}
        <header
          className={cn("app-header shell-header", mobileFocusMode && "max-lg:hidden")}
        >
          <button
            type="button"
            aria-label={mobileMenuOpen ? "Fechar menu" : "Abrir menu"}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-workspace-menu"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="shell-icon-button shell-mobile-toggle lg:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-[18px] w-[18px]" />
            ) : (
              <Menu className="h-[18px] w-[18px]" />
            )}
          </button>

          <div className="shell-header-title">
            <span className="shell-eyebrow">Organizafy</span>
            <span className="shell-current-page">{currentPage}</span>
          </div>

          <div className="shell-header-space" />

          <div className="shell-header-tools">
            <div className="shell-shortcuts hidden sm:block">
              <Shortcuts />
            </div>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div
            className="app-mobile-drawer shell-mobile-overlay fixed inset-0 z-[60] lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div className="absolute inset-0 bg-black/70" />
            <aside
              ref={mobileMenuRef}
              id="mobile-workspace-menu"
              className="shell-mobile-menu relative h-full w-[min(18.5rem,86vw)] animate-slide-in-left"
              onClick={(event) => event.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Menu principal"
            >
              <div className="shell-mobile-brand">
                <NavLink
                  to="/"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Organizafy"
                >
                  <OrganizafyBrand />
                </NavLink>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="shell-icon-button"
                  aria-label="Fechar menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <nav className="shell-mobile-nav px-3" aria-label="Menu principal">
                <SideNav onNavigate={() => setMobileMenuOpen(false)} />
              </nav>

              <div className="shell-mobile-account">
                <NavLink
                  to="/config"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-w-0 flex-1 items-center gap-2.5"
                >
                  <span className="shell-avatar">{initials}</span>
                  <span className="shell-account-name">
                    {displayName}
                    <span>{user?.email || "Configurações"}</span>
                  </span>
                </NavLink>
                <button
                  type="button"
                  onClick={signOut}
                  className="shell-icon-button ml-auto"
                  title="Sair"
                  aria-label="Sair da conta"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <div
          className={cn(
            "app-body flex min-h-[100dvh] min-w-0",
            mobileFocusMode && "app-body-focus",
          )}
        >
          <main
            id="workspace-content"
            tabIndex={-1}
            className={cn(
              "app-main min-w-0 flex-1 overflow-x-clip",
              mobileFocusMode && "app-main-focus",
            )}
          >
            <div
              className={cn(
                "app-page-frame min-w-0",
                mobileFocusMode && "app-page-frame-focus",
              )}
            >
              {children}
            </div>
          </main>
        </div>

        {/* Mobile Bottom Bar */}
        <nav
          className={cn(
            "mobile-bottom-nav shell-bottom-nav fixed inset-x-0 bottom-0 z-50 flex items-center justify-around lg:hidden",
            mobileFocusMode && "hidden",
          )}
          aria-label="Navegação rápida"
        >
          {mobilePrimaryItems.map((item) => {
            const isActive = isItemActive(item, location.pathname);
            return (
              <NavLink
                key={item.path}
                to={item.path}
                aria-label={item.title}
                className={cn(
                  "shell-bottom-link flex min-w-0 flex-1 touch-manipulation flex-col items-center",
                  isActive && "is-active",
                )}
              >
                <span className="shell-bottom-icon">
                  <item.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                </span>
                <span className="w-full truncate text-center text-[11px] font-medium">
                  {item.title}
                </span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Mais opções"
            aria-expanded={mobileMenuOpen}
            className={cn(
              "shell-bottom-link flex min-w-0 flex-1 touch-manipulation flex-col items-center",
              mobileMenuOpen && "is-active",
            )}
          >
            <span className="shell-bottom-icon">
              <MoreHorizontal className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            </span>
            <span className="w-full truncate text-center text-[11px] font-medium">
              Mais
            </span>
          </button>
        </nav>
      </div>
    </AppLayoutContext.Provider>
  );
}
