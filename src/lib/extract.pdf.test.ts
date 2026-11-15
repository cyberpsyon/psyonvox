import { describe, it, expect } from "vitest";
import { linesToText, type PdfItem } from "./extract";
const item = (str: string, x: number, w: number, y = 100): PdfItem => ({ str, x, w, y, h: 10 });
describe("PDF line joining", () => {
  it("inserts spaces only at visible gaps", () => {
    expect(linesToText([item("Hello", 0, 30), item("world", 33, 30), item(",", 63.2, 5), item("again ", 72, 20), item("ok", 95, 10)])).toBe("Hello world, again ok");
  });
  it("joins close runs", () => expect(linesToText([item("Hello", 0, 30), item("world", 30.5, 30)])).toBe("Helloworld"));
  it("orders separate lines from top to bottom", () => expect(linesToText([item("Bottom", 0, 20, 88), item("Top", 0, 20, 100)])).toBe("Top\nBottom"));
});
