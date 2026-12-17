import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import "../i18n";
import { TabBar } from "./TabBar";

describe("TabBar", () => {
  it("renders the four Phase 1 tabs with Greek labels", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TabBar />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText("Σήμερα")).toBeInTheDocument();
    expect(screen.getByText("Ημέρα")).toBeInTheDocument();
    expect(screen.getByText("Τάσεις")).toBeInTheDocument();
    expect(screen.getByText("Οικογένεια")).toBeInTheDocument();
  });
});
