import { describe, expect, it } from "vitest";
import { fitLabel } from "./components/OfficeFloor";

describe("床の名札", () => {
  it("入るときはそのまま、少し長ければ小さく", () => {
    expect(fitLabel("iOSアプリ開発部", 200)).toEqual({ lines: ["iOSアプリ開発部"], size: 13 });
    expect(fitLabel("iOSアプリ開発部", 100).size).toBeLessThan(13);
  });
  it("もっと長ければ 2 行に分け、それでも入らなければ「…」で切る", () => {
    const two = fitLabel("Agent Officeプロモーション推進部", 110);
    expect(two.lines.length).toBe(2);
    expect(two.lines.join("")).toBe("Agent Officeプロモーション推進部");
    const cut = fitLabel("Agent Officeプロモーション推進部とマーケティング部", 80);
    expect(cut.lines.length).toBe(2);
    expect(cut.lines[1].endsWith("…")).toBe(true);
  });
});
