import { describe, expect, it } from "vitest";
import type { CardSettings, SquareDraft } from "./types";
import { hasUnsavedChanges } from "./unsaved";

const settings: CardSettings = {
  name: "My card",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "SET",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};
const custom: CardSettings = { ...settings, customFreeSpaceLabel: "Run a marathon" };
const run: SquareDraft = { label: "Run", kind: "CHECK", goal: 1 };
const count: SquareDraft = { label: "Read", kind: "COUNTER", goal: 5 };
const blank: SquareDraft = { label: "", kind: "CHECK", goal: 1 };

const settingsChanged = (loaded: CardSettings, current: CardSettings) =>
  hasUnsavedChanges({ settings: loaded, squares: [] }, { settings: current, squares: [] });
const squaresChanged = (loaded: SquareDraft[], current: SquareDraft[]) =>
  hasUnsavedChanges({ settings, squares: loaded }, { settings, squares: current });

describe("hasUnsavedChanges", () => {
  it("is false for equal contents in different objects", () => {
    expect(settingsChanged(custom, { ...custom })).toBe(false);
    expect(squaresChanged([run, count], [{ ...run }, { ...count }])).toBe(false);
  });

  it("ignores whitespace around the name, center text and labels", () => {
    expect(settingsChanged(custom, { ...custom, name: "  My card " })).toBe(false);
    expect(settingsChanged(custom, { ...custom, customFreeSpaceLabel: " Run a marathon " })).toBe(
      false,
    );
    expect(squaresChanged([run], [{ ...run, label: " Run " }])).toBe(false);
  });

  it.each<[string, Partial<CardSettings>]>([
    ["name", { name: "Other" }],
    ["grid size", { gridSize: 5 }],
    ["free space", { hasFreeSpace: false }],
    ["layout", { layout: "RANDOM" }],
    ["visibility", { visibleToFriends: false }],
    ["center text", { customFreeSpaceLabel: "Swim" }],
    ["center turned off", { customFreeSpaceLabel: null }],
    ["center hidden", { customFreeSpaceHiddenFromFriends: true }],
  ])("notices a changed %s", (_name, change) => {
    expect(settingsChanged(custom, { ...custom, ...change })).toBe(true);
  });

  it("notices the custom center turned on before it has text", () => {
    expect(settingsChanged(settings, { ...settings, customFreeSpaceLabel: "" })).toBe(true);
  });

  it("treats a missing hidden flag as false", () => {
    expect(settingsChanged(custom, { ...custom, customFreeSpaceHiddenFromFriends: false })).toBe(
      false,
    );
    expect(squaresChanged([run], [{ ...run, hiddenFromFriends: false }])).toBe(false);
  });

  it("ignores untouched blank squares at the end only", () => {
    expect(squaresChanged([], [blank, { ...blank, label: "  " }])).toBe(false);
    expect(squaresChanged([run, blank], [run])).toBe(false);
    expect(squaresChanged([run], [blank, run])).toBe(true);
  });

  it.each<[string, SquareDraft]>([
    ["a counter", { ...blank, kind: "COUNTER", goal: 2 }],
    ["hidden", { ...blank, hiddenFromFriends: true }],
  ])("notices a blank square made %s", (_name, square) => {
    expect(squaresChanged([run], [run, blank, square])).toBe(true);
  });

  it.each<[string, Partial<SquareDraft>]>([
    ["label", { label: "Write" }],
    ["kind", { kind: "CHECK", goal: 1 }],
    ["goal", { goal: 6 }],
    ["hidden flag", { hiddenFromFriends: true }],
  ])("notices a changed square %s", (_name, change) => {
    expect(squaresChanged([count], [{ ...count, ...change }])).toBe(true);
  });

  it("ignores positions", () => {
    const at = (position: number) => ({ ...run, position });
    expect(squaresChanged([at(0)], [at(5)])).toBe(false);
  });
});
