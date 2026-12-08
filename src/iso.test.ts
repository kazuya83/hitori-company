import { describe, expect, it } from "vitest";
import { buildOffice } from "./iso";

describe("オフィスの席", () => {
  const l = buildOffice(5);
  const idx = (key: string) => l.solids.findIndex((s) => s.key === key);

  it("向かい合わせの席（手前向きと奥向き）がある", () => {
    expect(l.seats.length).toBeGreaterThanOrEqual(16);
    expect(l.seats.some((s) => s.facing === "front")).toBe(true);
    expect(l.seats.some((s) => s.facing === "back")).toBe(true);
    expect(l.managerSeats.every((s) => s.facing === "front")).toBe(true);
  });

  it("手前を向く人: 椅子 → 体 → 机 → ノートPC → 腕 の順に描く", () => {
    // seat-0 は島 0 の奥の列（手前を向く）
    expect(idx("chair-back-0")).toBeLessThan(idx("body-0"));
    expect(idx("body-0")).toBeLessThan(idx("desk-0"));
    expect(idx("desk-0")).toBeLessThan(idx("laptop-0"));
    expect(idx("laptop-0")).toBeLessThan(idx("arms-0"));
  });

  it("奥を向く人: 机 → ノートPC → 腕 → 体 → 背もたれ の順に描く", () => {
    // seat-2 は島 0 の手前の列（奥を向く）
    expect(idx("desk-2")).toBeLessThan(idx("laptop-2"));
    expect(idx("laptop-2")).toBeLessThan(idx("arms-2"));
    expect(idx("arms-2")).toBeLessThan(idx("body-2"));
    expect(idx("body-2")).toBeLessThan(idx("chair-back-2"));
  });
});
