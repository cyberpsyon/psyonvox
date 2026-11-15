// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { htmlBlocks } from "./extract";

const html = "<h1>T</h1><p>One.</p><div>Two <b>bold</b> two.</div><ul><li><p>Three.</p></li><li>Four</li></ul><blockquote>Five <p>Six</p> seven</blockquote><script>x()</script>";
const expected = ["T", "One.", "Two bold two.", "Three.", "Four", "Five", "Six", "seven"];
describe("htmlBlocks", () => {
  it.each(["text/html", "application/xhtml+xml"] as const)("extracts %s once in order", (type) => {
    const source = type === "text/html" ? html : `<html xmlns="http://www.w3.org/1999/xhtml"><body>${html}</body></html>`;
    const doc = new DOMParser().parseFromString(source, type);
    const blocks = htmlBlocks(type === "text/html" ? doc.body : doc.documentElement);
    expect(blocks.map((b) => b.text)).toEqual(expected);
    expect(blocks[0].kind).toBe("heading");
  });
  it("omits skipped elements nested inside inline content", () => {
    const doc = new DOMParser().parseFromString("<p>Before <span>middle<script>hidden()</script> end</span> after.</p>", "text/html");
    expect(htmlBlocks(doc.body).map((b) => b.text)).toEqual(["Before middle end after."]);
  });
});
