import { describe, expect, test } from "bun:test";
import { formatCompactTokens, formatElapsed } from "../src/format";

describe("formatCompactTokens", () => {
  test("clamps non-positive and non-finite values to zero", () => {
    expect(formatCompactTokens(0)).toBe("0");
    expect(formatCompactTokens(-12)).toBe("0");
    expect(formatCompactTokens(Number.NaN)).toBe("0");
  });

  test("keeps small counts intact", () => {
    expect(formatCompactTokens(999)).toBe("999");
  });

  test("uses k for thousands and M for millions", () => {
    expect(formatCompactTokens(1234)).toBe("1.2k");
    expect(formatCompactTokens(123456)).toBe("123k");
    expect(formatCompactTokens(1_400_000)).toBe("1.4M");
  });
});

describe("formatElapsed", () => {
  test("formats minutes and hours", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(65)).toBe("1:05");
  });

  test("adds an hour component when needed", () => {
    expect(formatElapsed(3661)).toBe("1:01:01");
  });

  test("clamps negative durations", () => {
    expect(formatElapsed(-3)).toBe("0:00");
  });
});
