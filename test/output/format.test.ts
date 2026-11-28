import { renderOutput, type RenderInput } from "../../src/output/format";
import type { SuccessEnvelope } from "../../src/output/envelope";

function envelope(data: unknown = {}): SuccessEnvelope {
  return { ok: true, command: "search", baseUrl: "http://jira.test", data, durationMs: 3 };
}

function render(overrides: Partial<RenderInput>): string {
  return renderOutput({
    envelope: envelope(),
    format: "table",
    maxColWidth: 20,
    ...overrides,
  });
}

describe("renderOutput", () => {
  test("renders a table with headers, separator and rows", () => {
    const text = render({
      table: {
        columns: [{ name: "KEY" }, { name: "STATUS" }],
        rows: [{ KEY: "DEMO-1", STATUS: "Open" }],
      },
    });

    const lines = text.split("\n");
    expect(lines[0]).toContain("KEY");
    expect(lines[1]).toMatch(/^-+\s+-+$/);
    expect(lines[2]).toContain("DEMO-1");
  });

  test("truncates long cells and marks them with an ellipsis", () => {
    const text = render({
      table: {
        columns: [{ name: "SUMMARY" }],
        rows: [{ SUMMARY: "a very long summary that will not fit" }],
      },
      maxColWidth: 10,
    });

    expect(text).toContain("…");
    const rowWidth = text.split("\n")[2].length;
    expect(rowWidth).toBeLessThanOrEqual(10);
  });

  test("prints (no rows) for an empty table", () => {
    const text = render({ table: { columns: [{ name: "KEY" }], rows: [] } });
    expect(text).toContain("(no rows)");
  });

  test("renders multiline detail values with aligned continuation lines", () => {
    const text = render({
      detail: [
        { label: "Key", value: "DEMO-1" },
        { label: "Description", value: "line one\nline two" },
      ],
    });

    const lines = text.split("\n");
    const labelWidth = "Description".length;
    expect(lines[0]).toBe(`${"Key".padEnd(labelWidth)}  DEMO-1`);
    expect(lines[1]).toBe(`${"Description".padEnd(labelWidth)}  line one`);
    expect(lines[2]).toBe(`${" ".repeat(labelWidth)}  line two`);
  });

  test("renders a missing detail value as a dash", () => {
    const text = render({
      detail: [{ label: "Attachment", value: undefined as unknown as string }],
    });
    expect(text).toBe("Attachment  -");
  });

  test("escapes newlines and tabs inside table cells", () => {
    const text = render({
      table: { columns: [{ name: "BODY" }], rows: [{ BODY: "a\nb\tc" }] },
      maxColWidth: 40,
    });

    expect(text).toContain("a\\nb\\tc");
    expect(text.split("\n").length).toBe(3);
  });

  test("quotes csv cells containing commas or quotes", () => {
    const text = render({
      format: "csv",
      table: {
        columns: [{ name: "A" }, { name: "B" }],
        rows: [{ A: 'x,"y"', B: "plain" }],
      },
    });

    expect(text.split("\n")[1]).toBe('"x,""y""",plain');
  });

  test("emits the full envelope for json output", () => {
    const text = render({ format: "json" });
    const parsed = JSON.parse(text);
    expect(parsed).toMatchObject({ ok: true, command: "search", baseUrl: "http://jira.test" });
    expect(typeof parsed.durationMs).toBe("number");
  });

  test("emits compact json as a single line with no indent", () => {
    const text = render({ format: "json", compact: true });
    expect(text.includes("\n")).toBe(false);
    const parsed = JSON.parse(text);
    expect(parsed).toMatchObject({ ok: true, command: "search" });
  });

  test("compact json is semantically equal to pretty json", () => {
    const pretty = render({ format: "json" });
    const compact = render({ format: "json", compact: true });
    expect(JSON.parse(pretty)).toEqual(JSON.parse(compact));
  });

  test("falls back to json data when there is no table or detail", () => {
    const text = render({ envelope: envelope({ hello: "world" }), format: "table" });
    expect(JSON.parse(text)).toEqual({ hello: "world" });
  });
});
