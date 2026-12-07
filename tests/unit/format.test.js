import { describe, expect, it } from "vitest";
import {
  collageFileName,
  comparisonFileName,
  displayCustomer,
  formatJobDate,
  safeFilePart,
} from "../../src/format.js";
import { esc } from "../../src/html.js";
import { parseRoute } from "../../src/router.js";

describe("format", () => {
  it("formats a local calendar date", () => {
    const stamp = new Date(2026, 11, 7, 15, 4).getTime();
    expect(formatJobDate(stamp)).toBe("2026年12月7日");
  });

  it("names unnamed customers and strips unsafe filename characters", () => {
    expect(displayCustomer("  ")).toBe("未填客戶");
    expect(displayCustomer("王先生")).toBe("王先生");
    expect(safeFilePart("a/b:c*")).toBe("abc");
    expect(safeFilePart("   ")).toBe("未命名");
    expect(comparisonFileName({ customerName: "王/先生", label: "落地窗", layout: "stack" })).toBe(
      "對照-上下-王先生-落地窗.jpg",
    );
    expect(comparisonFileName({ customerName: "", label: "", layout: "side" })).toBe(
      "對照-左右-未命名-未命名.jpg",
    );
    expect(collageFileName("大里清潔")).toBe("對照全部-大里清潔.jpg");
  });

  it("escapes text that would break the page", () => {
    expect(esc(`<img alt="x">`)).toBe("&lt;img alt=&quot;x&quot;&gt;");
  });
});

describe("routes", () => {
  it("parses every screen", () => {
    expect(parseRoute("")).toEqual({ name: "home" });
    expect(parseRoute("#/")).toEqual({ name: "home" });
    expect(parseRoute("#/new")).toEqual({ name: "new-job" });
    expect(parseRoute("#/settings")).toEqual({ name: "settings" });
    expect(parseRoute("#/job/job1")).toEqual({ name: "job", jobId: "job1" });
    expect(parseRoute("#/job/job1/new-pair")).toEqual({ name: "new-pair", jobId: "job1" });
    expect(parseRoute("#/job/job1/pair/pair1")).toEqual({
      name: "pair",
      jobId: "job1",
      pairId: "pair1",
    });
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
    expect(parseRoute("#/nope")).toEqual({ name: "home" });
  });
});
