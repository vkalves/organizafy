import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { CheckSquare, Network, Presentation, ShieldCheck, StickyNote } from "lucide-react";
import { OrganizafyBrand } from "./OrganizafyBrand";
import { SilverNebula } from "./SilverNebula";
import "./AuthLayout.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-layout">
      <div className="auth-shell">
        <section className="auth-showcase relative overflow-hidden" aria-label="Conheça a Organizafy">
          <div className="pointer-events-none absolute inset-0 opacity-35" aria-hidden="true">
            <SilverNebula />
          </div>
          <div className="auth-showcase-topline relative z-10">
            <Link to="/auth" aria-label="Organizafy · Tela inicial">
              <OrganizafyBrand />
            </Link>
            <span>SEU WORKSPACE. EM FOCO.</span>
          </div>
          <div className="auth-showcase-copy relative z-10 my-auto">
            <p className="auth-showcase-kicker">PLANEJE. CRIE. EXECUTE.</p>
            <h1>
              Tudo organizado.
              <br />
              <span>Em um só lugar.</span>
            </h1>
            <p>
              Gerencie tarefas, notas, apresentações em slides, mapas mentais, funis,
              financeiro e links sem distrações.
            </p>
            <div className="auth-showcase-features" aria-label="Recursos principais">
              <span>
                <CheckSquare size={14} aria-hidden="true" /> Tarefas
              </span>
              <span>
                <StickyNote size={14} aria-hidden="true" /> Notas
              </span>
              <span>
                <Presentation size={14} aria-hidden="true" /> Slides
              </span>
              <span>
                <Network size={14} aria-hidden="true" /> Mapas
              </span>
            </div>
          </div>
          <div className="auth-showcase-footer relative z-10">
            <span /> ORGANIZAFY SILVER WORKSPACE.
          </div>
        </section>
        <section className="auth-form-area" aria-label="Acesso à sua conta">
          <div className="auth-card">
            <Link className="auth-form-brand" to="/auth" aria-label="Organizafy · Tela inicial">
              <OrganizafyBrand />
            </Link>
            {children}
            <p className="auth-security">
              <ShieldCheck size={13} aria-hidden="true" /> Seu espaço. Seu controle.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
