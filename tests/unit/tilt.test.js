import { describe, expect, it } from "vitest";
import { tiltDelta, tiltMatched } from "../../src/tilt.js";

describe("tilt guide", () => {
  it("treats about five degrees as close enough", () => {
    expect(tiltMatched({ beta: 10, gamma: -2 }, { beta: 15, gamma: 3 })).toBe(true);
    expect(tiltMatched({ beta: 10, gamma: -2 }, { beta: 15.1, gamma: 3 })).toBe(false);
    expect(tiltMatched({ beta: 10, gamma: 0 }, { beta: 10, gamma: 8 })).toBe(false);
  });

  it("ignores a full turn and missing readings", () => {
    expect(tiltDelta(-170, 170)).toBe(20);
    expect(tiltMatched({ beta: 179, gamma: 0 }, { beta: -178, gamma: 1 })).toBe(true);
    expect(tiltMatched(null, { beta: 0, gamma: 0 })).toBe(false);
    expect(tiltMatched({ beta: 0, gamma: 0 }, { beta: null, gamma: 0 })).toBe(false);
  });
});