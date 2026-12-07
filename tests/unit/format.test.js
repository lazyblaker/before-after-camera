import { describe, expect, it } from "vitest";
import { comparisonFileName, formatWhen } from "../../src/format.js";
import { esc } from "../../src/html.js";
import { parseRoute } from "../../src/router.js";

describe("format", () => {
  it("formats a local calendar date", () => {
    const stamp = new Date(2026, 11, 7, 15, 4).getTime();
    expect(formatWhen(stamp)).toBe("2026年12月7日");
  });

  it("names the file from the layout and the time", () => {
    const stamp = new Date(2026, 11, 7, 15, 4).getTime();
    expect(comparisonFileName("stack", stamp)).toBe("對照-上下-20261207-1504.jpg");
    expect(comparisonFileName("side", stamp)).toBe("對照-左右-20261207-1504.jpg");
  });

  it("escapes text that would break the page", () => {
    expect(esc(`<img alt="x">`)).toBe("&lt;img alt=&quot;x&quot;&gt;");
  });
});

describe("routes", () => {
  it("opens on the camera and reaches a pair", () => {
    expect(parseRoute("")).toEqual({ name: "home", which: "before", pairId: null });
    expect(parseRoute("#/")).toEqual({ name: "home", which: "before", pairId: null });
    expect(parseRoute("#/list")).toEqual({ name: "list" });
    expect(parseRoute("#/pair/pair1")).toEqual({ name: "pair", pairId: "pair1" });
    expect(parseRoute("#/camera/pair1/before")).toEqual({
      name: "camera",
      pairId: "pair1",
      which: "before",
    });
    expect(parseRoute("#/camera/pair1/after")).toEqual({
      name: "camera",
      pairId: "pair1",
      which: "after",
    });
    expect(parseRoute("#/nope")).toEqual({ name: "home", which: "before", pairId: null });
  });
});
