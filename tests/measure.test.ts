import { describe, expect, it } from "vitest";
import { delta, isBetter, isOrigin, readNumber } from "@/lib/measure";

describe("readNumber", () => {
  it("читає кому й крапку", () => {
    expect(readNumber("4,35", 50, false)).toBe(4.35);
    expect(readNumber(" 9.1 ", 50, false)).toBe(9.1);
  });
  it("порожнє поле — null, не число — undefined", () => {
    expect(readNumber("", 100, true)).toBeNull();
    expect(readNumber("abc", 100, true)).toBeUndefined();
    expect(readNumber("-5", 100, true)).toBeUndefined();
  });
  it("не пропускає поза межами й дробове для цілих", () => {
    expect(readNumber("101", 100, true)).toBeUndefined();
    expect(readNumber("78.5", 100, true)).toBeUndefined();
    expect(readNumber("78", 100, true)).toBe(78);
  });
});

describe("delta", () => {
  it("рахує різницю й округлює", () => {
    expect(delta(5, 9)).toBe(4);
    expect(delta(0.1, 0.3)).toBe(0.2);
  });
  it("без одного з чисел — null", () => {
    expect(delta(null, 9)).toBeNull();
    expect(delta(5, undefined)).toBeNull();
  });
});

describe("isBetter / isOrigin", () => {
  it("ємність більше — краще, цикли — нейтрально", () => {
    expect(isBetter("capacityPct", 20)).toBe(true);
    expect(isBetter("capacityPct", -3)).toBe(false);
    expect(isBetter("cycles", 1)).toBeNull();
    expect(isBetter("watts", 0)).toBeNull();
  });
  it("знає лише свої походження", () => {
    expect(isOrigin("copy")).toBe(true);
    expect(isOrigin("fake")).toBe(false);
  });
});
