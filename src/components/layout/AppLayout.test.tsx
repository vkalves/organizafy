import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "qa", email: "qa@example.test" }, signOut: vi.fn() }),
}));
vi.mock("@/components/shortcuts/Shortcuts", () => ({ Shortcuts: () => null }));
import { AppLayout } from "./AppLayout";

function Location() {
  return <output aria-label="Rota atual">{useLocation().pathname}</output>;
}

function show() {
  render(
    <MemoryRouter initialEntries={["/"]}>
      <AppLayout>
        <Location />
      </AppLayout>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const destinations = [
  "/",
  "/tarefas",
  "/notas",
  "/slides",
  "/mapas",
  "/funis",
  "/financeiro",
  "/links",
  "/config",
];

describe("Organizafy — navegação", () => {
  it("prioriza Dashboard, Tarefas, Notas e Slides na barra móvel, mantendo os demais destinos em Mais", () => {
    show();
    const quickNav = screen.getByRole("navigation", { name: "Navegação rápida" });
    expect(within(quickNav).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/",
      "/tarefas",
      "/notas",
      "/slides",
    ]);
    expect(within(quickNav).getByRole("button", { name: "Mais opções" })).toBeInTheDocument();
  });

  it("inicia minimizado, expande ao passar o mouse e mantém todos os destinos da Organizafy acessíveis", () => {
    show();
    const sidebar = screen.getByRole("complementary", { name: "Menu lateral" });
    const nav = screen.getByRole("navigation", { name: "Menu principal" });
    const shell = sidebar.closest(".workspace-shell");

    expect(shell).not.toHaveClass("shell-expanded");

    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(destinations);
    for (const link of links) {
      expect(link).toHaveAccessibleName();
      fireEvent.click(link);
      expect(screen.getByLabelText("Rota atual")).toHaveTextContent(link.getAttribute("href")!);
    }

    fireEvent.mouseEnter(sidebar);
    expect(shell).toHaveClass("shell-expanded");
    expect(within(nav).getByText("Mapas Mentais")).toBeInTheDocument();

    fireEvent.mouseLeave(sidebar);
    expect(shell).not.toHaveClass("shell-expanded");
  });

  it("mantém todos os destinos no menu móvel e fecha ao navegar", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Mais opções" }));
    const dialog = screen.getByRole("dialog", { name: "Menu principal" });
    const nav = within(dialog).getByRole("navigation", { name: "Menu principal" });
    expect(within(nav).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(destinations);
    fireEvent.click(within(nav).getByRole("link", { name: "Configurações" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Rota atual")).toHaveTextContent("/config");
  });
});
