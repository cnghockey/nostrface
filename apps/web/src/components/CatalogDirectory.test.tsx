// @vitest-environment jsdom
/**
 * UX regression tests for the /discover/3d model directory
 * (CatalogDirectory) — operator feedback 2026-12-16: the model catalog used
 * to render ~2000 archives as one unbounded flat list.
 *
 * Pinned behaviours:
 *  1. render cap — the DOM never materializes more than the top-N page of
 *     rows (default 50), and virtualization keeps rendered rows to the
 *     visible window even after "Show more" grows the page;
 *  2. search — fuzzy modelId filtering narrows the directory and the
 *     fly-to callback fires with the clicked entry only;
 *  3. scrolling — only the windowed slice is re-rendered on scroll
 *     (rows swap without unmounting the container);
 *  4. family grouping — group headers collapse/expand their rows.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  CatalogDirectory,
  DEFAULT_PAGE_SIZE,
  ROW_HEIGHT_PX,
  computeVisibleWindow,
  familyOf,
  fuzzyMatch,
  type CatalogDirectoryEntry,
} from "./CatalogDirectory";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function makeEntries(n: number): CatalogDirectoryEntry[] {
  const families = ["qwen", "llama", "glm", "deepseek", "misc"];
  return Array.from({ length: n }, (_, i) => {
    const fam = families[i % families.length];
    return {
      key: `t${i}`,
      modelId: `${fam}-model-${i}`,
      label: `${fam}-model-${i}`,
      role: "base",
      leafCount: (i % 7) + 1,
    };
  });
}

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = "";
});

function mount(node: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
  return container;
}

function rowButtons(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-testid="directory-row"]'),
  );
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  )!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("CatalogDirectory pure helpers", () => {
  it("fuzzyMatch: substring, subsequence and empty term", () => {
    expect(fuzzyMatch("Qwen3-VL-8B-Instruct", "qwen")).toBe(true);
    expect(fuzzyMatch("Qwen3-VL-8B-Instruct", "qw3vl")).toBe(true);
    expect(fuzzyMatch("Qwen3-VL-8B-Instruct", "zzz")).toBe(false);
    expect(fuzzyMatch("anything", "  ")).toBe(true);
  });

  it("familyOf: leading identifier segment", () => {
    expect(familyOf("Qwen3-VL-8B")).toBe("qwen3");
    expect(familyOf("org/model-name")).toBe("org");
    expect(familyOf("tts_piper_tts")).toBe("tts");
  });

  it("computeVisibleWindow: windowed slice with overscan spacers", () => {
    const win = computeVisibleWindow(0, 440, 1000);
    expect(win.start).toBe(0);
    expect(win.end).toBeLessThan(30); // far below 1000 rows
    expect(win.padTop).toBe(0);
    expect(win.padBottom).toBe((1000 - win.end) * ROW_HEIGHT_PX);

    const win2 = computeVisibleWindow(4400, 440, 1000); // scrolled 10 rows
    expect(win2.start).toBeGreaterThan(0);
    expect(win2.padTop).toBe(win2.start * ROW_HEIGHT_PX);
  });
});

describe("CatalogDirectory component", () => {
  it("caps rendered rows at the top-N page even with 2000 entries", () => {
    const entries = makeEntries(2000);
    const container = mount(
      <CatalogDirectory
        entries={entries}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
    );
    // DOM materializes at most DEFAULT_PAGE_SIZE rows (and far fewer with
    // virtualization: only the visible window + overscan).
    expect(rowButtons(container).length).toBeLessThanOrEqual(DEFAULT_PAGE_SIZE);
    expect(rowButtons(container).length).toBeLessThan(entries.length);
    // "Show more" affordance is present and reports the true totals.
    const more = container.querySelector<HTMLButtonElement>(
      '[data-testid="directory-show-more"]',
    )!;
    expect(more).not.toBeNull();
    expect(more.textContent).toContain(`of ${entries.length}`);
    expect(more.textContent).toContain(`${DEFAULT_PAGE_SIZE}`);
  });

  it("Show more grows the page without materializing all rows", () => {
    const entries = makeEntries(300);
    const container = mount(
      <CatalogDirectory
        entries={entries}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
    );
    const more = container.querySelector<HTMLButtonElement>(
      '[data-testid="directory-show-more"]',
    )!;
    act(() => {
      more.click();
    });
    expect(more.textContent).toContain(`${2 * DEFAULT_PAGE_SIZE}`);
    expect(rowButtons(container).length).toBeLessThanOrEqual(2 * DEFAULT_PAGE_SIZE);
    expect(rowButtons(container).length).toBeLessThan(entries.length);
    // All entries beyond the page are still not rendered.
    expect(rowButtons(container).length).toBeLessThan(300);
  });

  it("search filters by modelId and fly-to fires only for clicked rows", () => {
    const entries = makeEntries(120);
    const selected: CatalogDirectoryEntry[] = [];
    const container = mount(
      <CatalogDirectory
        entries={entries}
        onSelect={(e) => selected.push(e)}
        onClose={() => undefined}
      />,
    );
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Filter models by id"]',
    )!;
    setInputValue(input, "qwen");

    const rows = rowButtons(container);
    expect(rows.length).toBeGreaterThan(0);
    // Only qwen-family entries remain selectable.
    for (const r of rows) {
      expect(r.getAttribute("title")!.toLowerCase()).toContain("qwen");
    }
    expect(container.textContent).toContain("Matches");

    // Click fly-to contract: onSelect receives exactly the clicked entry.
    act(() => {
      rows[0].click();
    });
    expect(selected).toHaveLength(1);
    expect(selected[0].modelId).toBe(rows[0].getAttribute("title"));
    expect(selected[0].modelId.toLowerCase()).toContain("qwen");
  });

  it("no-match query shows the empty state", () => {
    const container = mount(
      <CatalogDirectory
        entries={makeEntries(40)}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
    );
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Filter models by id"]',
    )!;
    setInputValue(input, "zzzqqq");
    expect(rowButtons(container).length).toBe(0);
    expect(container.textContent).toContain("No matching models.");
  });

  it("scrolling swaps the rendered window (virtualization stays smooth)", () => {
    const entries = makeEntries(500);
    const container = mount(
      <CatalogDirectory
        entries={entries}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
    );
    const scroller = container.querySelector<HTMLElement>(
      '[data-testid="directory-scroll"]',
    )!;
    const before = rowButtons(container).map((b) => b.getAttribute("title"));

    // jsdom has no real scrolling — stub scrollTop and fire the event.
    const far = 40 * ROW_HEIGHT_PX;
    Object.defineProperty(scroller, "scrollTop", { value: far, configurable: true });
    act(() => {
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
    });

    const after = rowButtons(container).map((b) => b.getAttribute("title"));
    expect(after.length).toBeGreaterThan(0);
    expect(after).not.toEqual(before); // window moved to later rows
    // Rendered count stays bounded regardless of scroll depth.
    expect(after.length).toBeLessThanOrEqual(DEFAULT_PAGE_SIZE + 20);
  });

  it("family group headers collapse and expand their rows", () => {
    const entries = makeEntries(60);
    const container = mount(
      <CatalogDirectory
        entries={entries}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
    );
    const groupBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid^="group-"]',
    )!;
    expect(groupBtn).not.toBeNull();
    expect(groupBtn.getAttribute("aria-expanded")).toBe("true");
    const rowsBefore = rowButtons(container).length;

    act(() => {
      groupBtn.click();
    });
    expect(groupBtn.getAttribute("aria-expanded")).toBe("false");
    expect(rowButtons(container).length).toBeLessThan(rowsBefore);

    act(() => {
      groupBtn.click();
    });
    expect(groupBtn.getAttribute("aria-expanded")).toBe("true");
    expect(rowButtons(container).length).toBe(rowsBefore);
  });
});