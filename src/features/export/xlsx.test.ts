// @vitest-environment node
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { column, crc32, sheetName, toXlsx, xmlText } from "./xlsx";

/** The files of a ZIP, read back from its central directory. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = offset + 30 + view.getUint16(offset + 26, true);
    const data = bytes.subarray(start, start + packed);
    const raw = method === 8 ? new Uint8Array(inflateRawSync(data)) : data;
    expect(crc32(raw)).toBe(crc);
    files.set(name, new TextDecoder().decode(raw));
    at += 46 + nameLength;
  }
  return files;
}

describe("Excel workbook", () => {
  it("has the parts Excel needs, compressed, with checksums that match", async () => {
    const files = unzip(
      await toXlsx([
        { name: "Καταγραφές", filter: true, header: ["Α", "Β"], rows: [["x", 1]] },
        { name: "Πληροφορίες", header: ["Α"], rows: [] },
      ]),
    );
    expect([...files.keys()]).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
    ]);
    expect(files.get("xl/workbook.xml")).toContain('<sheet name="Καταγραφές" sheetId="1"');
    expect(files.get("xl/workbook.xml")).toContain("'Καταγραφές'!$A$1:$B$2");
    expect(files.get("xl/worksheets/sheet1.xml")).toContain('<autoFilter ref="A1:B2"/>');
    expect(files.get("xl/worksheets/sheet2.xml")).not.toContain("autoFilter");
  });

  it("writes text people typed as text, never as a formula (SEC-23)", async () => {
    const bad = ["=1+1", "+1", "-1", "@SUM(A1)", "\t=x", '=HYPERLINK("http://x","<y>")'];
    const sheet = unzip(
      await toXlsx([{ name: "S", header: ["note"], rows: bad.map((b) => [b]) }]),
    ).get("xl/worksheets/sheet1.xml")!;
    expect(sheet).not.toContain("<f>");
    expect(sheet.match(/t="inlineStr"/g)).toHaveLength(bad.length + 1);
    expect(sheet).toContain("=HYPERLINK(&quot;http://x&quot;,&quot;&lt;y&gt;&quot;)");
  });

  it("writes days and times as Excel dates, and numbers as numbers", async () => {
    const sheet = unzip(
      await toXlsx([
        {
          name: "S",
          header: ["day", "at", "clock", "n", "empty"],
          rows: [
            [
              { date: "2026-12-12" },
              { at: { date: "2026-12-12", minutes: 12 * 60 } },
              { clock: 6 * 60 },
              2.5,
              null,
            ],
          ],
        },
      ]),
    ).get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain('<c r="A2" s="1"><v>46368</v></c>');
    expect(sheet).toContain('<c r="B2" s="2"><v>46368.5</v></c>');
    expect(sheet).toContain('<c r="C2" s="3"><v>0.25</v></c>');
    expect(sheet).toContain('<c r="D2"><v>2.5</v></c>');
    expect(sheet).not.toContain('r="E2"');
  });

  it("names columns and sheets the way Excel does", () => {
    expect([0, 25, 26, 27, 701, 702].map(column)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
    expect(sheetName("a/b:c[d]*?\\".padEnd(40, "x"))).toHaveLength(31);
    expect(sheetName("a/b")).toBe("a b");
    expect(xmlText("a\u0001b & <c>")).toBe("ab &amp; &lt;c&gt;");
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});
