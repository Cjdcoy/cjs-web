import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServerCard } from "./ServerCard";
import type { ServerViewModel } from "./serverModel";

const emptyServer: ServerViewModel = {
  connectionAddress: "empty.example.invalid:28961",
  domain: "empty.example.invalid",
  game: "cod2",
  id: "cod2:empty.example.invalid:28961:102:0",
  ip: "203.0.113.11",
  mapId: 102,
  mapName: "mp_cjs_empty",
  online: true,
  playerCount: 0,
  players: [],
  port: 28_961,
};

const busyServer: ServerViewModel = {
  ...emptyServer,
  connectionAddress: "busy.example.invalid:28960",
  domain: "busy.example.invalid",
  playerCount: 3,
  players: [
    { admin: 0, id: 501, name: "Quick", ping: 45 },
    { admin: 0, id: 502, name: "Middling", ping: 150 },
    { admin: 0, id: null, name: "Slow", ping: 999 },
  ],
};

describe("ServerCard", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders a tile with the heading, map link and copy action but no roster", () => {
    const { container } = render(<ServerCard server={emptyServer} source="jh" layout="tile" />);

    const card = screen.getByRole("article", { name: "empty.example.invalid" });
    expect(card).toHaveAttribute("data-layout", "tile");
    expect(card).toHaveAttribute("data-populated", "false");
    expect(screen.getByRole("heading", { level: 2, name: "empty.example.invalid" })).toBeVisible();
    expect(screen.getByRole("link", { name: "mp_cjs_empty" })).toHaveAttribute(
      "href",
      "/maps/102?source=jh&lookup=cpid",
    );
    expect(screen.getByRole("img", { name: "Server online" })).toBeVisible();
    // Icon only: the address is the button's name and tooltip, not its text.
    const copy = screen.getByRole("button", { name: "Copy empty.example.invalid:28961" });
    expect(copy).toHaveAttribute("title", "Copy empty.example.invalid:28961");
    expect(copy).toHaveTextContent("");
    expect(screen.queryByText("Server empty")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Players" })).not.toBeInTheDocument();
    expect(container.querySelector(".server-card__count")).not.toBeInTheDocument();
    const thumbnail = container.querySelector(".server-card__visual-image");
    expect(thumbnail).toHaveAttribute("src", "/maps/thumbs/mp_cjs_empty.avif");
    expect(thumbnail).not.toHaveAttribute("srcset");
  });

  it("marks a populated card, its player count and each ping's quality", () => {
    const { container } = render(<ServerCard server={busyServer} source="jh" />);

    const card = screen.getByRole("article", { name: "busy.example.invalid" });
    expect(card).toHaveAttribute("data-populated", "true");
    expect(card).toHaveAttribute("data-layout", "card");
    // The full card offers the larger art and names the action, not the address, in its tooltip.
    expect(container.querySelector(".server-card__visual-image")).toHaveAttribute("srcset");
    expect(screen.getByRole("button", { name: "Copy busy.example.invalid:28960" })).toHaveAttribute(
      "title",
      "Copy address",
    );
    expect(container.querySelector(".server-card__count")).toHaveTextContent("3 players online");
    expect(screen.getByText("45 ms")).toHaveAttribute("data-quality", "good");
    expect(screen.getByText("150 ms")).toHaveAttribute("data-quality", "fair");
    expect(screen.getByText("999 ms")).toHaveAttribute("data-quality", "poor");
  });

  it("renders a list row with one line per player and no map art", () => {
    const { container } = render(<ServerCard server={busyServer} source="jh" layout="row" />);

    const card = screen.getByRole("article", { name: "busy.example.invalid" });
    expect(card).toHaveAttribute("data-layout", "row");
    expect(card).toHaveAttribute("data-populated", "true");
    expect(container.querySelector(".server-card__count")).toHaveTextContent("3 players online");
    // Each player is a line of the roster: name, then the ping with its quality.
    const players = within(screen.getByRole("list", { name: "Players" })).getAllByRole("listitem");
    expect(players.map((player) => player.textContent)).toEqual([
      "Quick45 ms",
      "Middling150 ms",
      "Slow999 ms",
    ]);
    expect(screen.getByText("150 ms")).toHaveAttribute("data-quality", "fair");
    expect(screen.getByRole("link", { name: "Quick" })).toHaveAttribute(
      "href",
      "/players/501?source=jh",
    );
    expect(screen.getByRole("link", { name: "mp_cjs_empty" })).toHaveAttribute(
      "href",
      "/maps/102?source=jh&lookup=cpid",
    );
    // A narrow row hides the address text, so the tooltip carries it as the tile's does.
    const copy = screen.getByRole("button", { name: "Copy busy.example.invalid:28960" });
    expect(copy).toHaveTextContent("busy.example.invalid:28960");
    expect(copy).toHaveAttribute("title", "Copy busy.example.invalid:28960");
    // No image element until the map name is hovered or focused, so the list fetches no map art.
    expect(container.querySelector("img")).not.toBeInTheDocument();
  });

  describe("list row map preview", () => {
    const preview = (container: HTMLElement) => container.querySelector(".server-card__preview");
    const openPreview = (container: HTMLElement) => {
      const image = preview(container);
      if (!image) throw new Error("The preview is not open");
      return image;
    };
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("opens after a short wait over the map name and closes at once", () => {
      const { container } = render(<ServerCard server={busyServer} source="jh" layout="row" />);
      const map = screen.getByRole("link", { name: "mp_cjs_empty" });

      // Sweeping past opens nothing.
      fireEvent.pointerEnter(map);
      wait(200);
      fireEvent.pointerLeave(map);
      wait(500);
      expect(preview(container)).not.toBeInTheDocument();

      fireEvent.pointerEnter(map);
      wait(300);
      const image = openPreview(container);
      expect(image).toHaveAttribute("src", "/maps/cards/mp_cjs_empty.avif");
      expect(image).toHaveAttribute("alt", "");
      expect(image).toHaveAttribute("data-placement", "below");
      // Invisible until loaded, so a slow or missing image shows no empty frame.
      expect(image).not.toHaveAttribute("data-loaded");
      fireEvent.load(image);
      expect(image).toHaveAttribute("data-loaded");

      fireEvent.pointerLeave(map);
      expect(preview(container)).not.toBeInTheDocument();
    });

    it("opens above the map name when there is more room there", () => {
      const { container } = render(<ServerCard server={busyServer} source="jh" layout="row" />);
      const map = screen.getByRole("link", { name: "mp_cjs_empty" });
      vi.spyOn(map, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, window.innerHeight - 40, 100, 20),
      );

      fireEvent.pointerEnter(map);
      wait(300);
      expect(preview(container)).toHaveAttribute("data-placement", "above");
    });

    it("opens on keyboard focus and closes on Escape or blur", () => {
      const { container } = render(<ServerCard server={busyServer} source="jh" layout="row" />);
      const map = screen.getByRole("link", { name: "mp_cjs_empty" });

      // Focus from a tap or click is not :focus-visible, and opens nothing.
      act(() => map.focus());
      wait(300);
      expect(preview(container)).not.toBeInTheDocument();
      act(() => map.blur());

      // jsdom never matches :focus-visible, so stand in for keyboard focus.
      vi.spyOn(map, "matches").mockReturnValue(true);
      act(() => map.focus());
      wait(300);
      expect(preview(container)).toBeInTheDocument();
      fireEvent.keyDown(map, { key: "Escape" });
      expect(preview(container)).not.toBeInTheDocument();

      act(() => map.blur());
      act(() => map.focus());
      wait(300);
      expect(preview(container)).toBeInTheDocument();
      act(() => map.blur());
      expect(preview(container)).not.toBeInTheDocument();
    });

    it("previews a map that has no page, and ignores touch", () => {
      const { container } = render(
        <ServerCard server={{ ...busyServer, mapId: null }} source="jh" layout="row" />,
      );
      const map = screen.getByText("mp_cjs_empty");
      expect(map.tagName).toBe("STRONG");

      fireEvent.pointerEnter(map, { pointerType: "touch" });
      wait(300);
      expect(preview(container)).not.toBeInTheDocument();

      fireEvent.pointerEnter(map, { pointerType: "mouse" });
      wait(300);
      expect(preview(container)).toBeInTheDocument();
    });

    it("shows nothing for a map without an image or one that fails to load", () => {
      const { container, rerender } = render(
        <ServerCard
          server={{ ...busyServer, mapName: "Map unavailable" }}
          source="jh"
          layout="row"
        />,
      );
      fireEvent.pointerEnter(screen.getByText("Map unavailable"));
      wait(300);
      expect(container.querySelector("img")).not.toBeInTheDocument();

      rerender(<ServerCard server={busyServer} source="jh" layout="row" />);
      const map = screen.getByRole("link", { name: "mp_cjs_empty" });
      fireEvent.pointerEnter(map);
      wait(300);
      fireEvent.error(openPreview(container));
      expect(preview(container)).not.toBeInTheDocument();
    });

    it("stays out of the card and the tile", () => {
      const { container } = render(<ServerCard server={busyServer} source="jh" />);
      fireEvent.pointerEnter(screen.getByRole("link", { name: "mp_cjs_empty" }));
      wait(300);
      expect(preview(container)).not.toBeInTheDocument();
    });
  });

  it("keeps a missing address in the tile for assistive technology only", () => {
    const noAddress = { ...emptyServer, connectionAddress: null };
    const { rerender } = render(<ServerCard server={noAddress} source="jh" layout="tile" />);
    expect(screen.getByText("Connection address unavailable")).toHaveClass("cjs-visually-hidden");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    rerender(<ServerCard server={noAddress} source="jh" layout="row" />);
    expect(screen.getByText("Connection address unavailable")).toHaveClass(
      "server-card__unavailable",
    );
  });

  it("copies from the whole address row and returns to idle after two seconds", async () => {
    vi.useFakeTimers();
    userEvent.setup(); // Installs the clipboard stub jsdom lacks.
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(<ServerCard server={busyServer} source="jh" />);

    const copy = screen.getByRole("button", { name: "Copy busy.example.invalid:28960" });
    expect(copy).toHaveTextContent("busy.example.invalid:28960");
    await act(async () => fireEvent.click(copy));
    expect(writeText).toHaveBeenCalledWith("busy.example.invalid:28960");
    expect(copy).toHaveAccessibleName("busy.example.invalid:28960 copied");
    expect(screen.getByRole("status")).toHaveTextContent(
      "busy.example.invalid:28960 copied to clipboard.",
    );

    act(() => vi.advanceTimersByTime(1_999));
    expect(copy).toHaveAccessibleName("busy.example.invalid:28960 copied");
    act(() => vi.advanceTimersByTime(1));
    expect(copy).toHaveAccessibleName("Copy busy.example.invalid:28960");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("offers a retry when the clipboard refuses, then returns to idle", async () => {
    vi.useFakeTimers();
    userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    const { unmount } = render(<ServerCard server={busyServer} source="jh" />);

    const copy = screen.getByRole("button", { name: "Copy busy.example.invalid:28960" });
    await act(async () => fireEvent.click(copy));
    expect(copy).toHaveAccessibleName("Retry copying busy.example.invalid:28960");
    expect(screen.getByRole("status")).toHaveTextContent("could not be copied");

    // Unmounting with the reset pending must leave no timer behind.
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
