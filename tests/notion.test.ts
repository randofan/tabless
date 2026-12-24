import { describe, expect, it } from "vitest";
import { bodyOf, notion, pageIdOf, plain, sameLink, sections } from "../services/agent-svc/src/notion.ts";
import { McpError } from "../services/agent-svc/src/mcp.ts";

/** A page that answers like Notion's tools: it takes a new block only after text it can find exactly once. */
function page(body: string, fail: (command: string, n: number) => unknown = () => null) {
  let text = body;
  const calls: { name: string; args: any }[] = [];
  const list = notion(async (name, args: any) => {
    calls.push({ name, args });
    const bad = fail(name, calls.length);
    if (bad instanceof Error) throw bad;
    if (bad) return bad;
    if (name === "notion-fetch") return { title: "Reading", url: "https://www.notion.so/r", text: `Here is the page:\n<page url="https://www.notion.so/r">\n<content>\n${text}\n</content>\n</page>` };
    const { position, content } = args;
    if (position.type === "end") text += `\n${content}`;
    else {
      const parts = `\n${text}\n`.split(`\n${position.anchor}\n`);
      if (parts.length !== 2) throw new McpError("Notion couldn't do that", true, "validation_error");
      text = `${parts[0]}\n${position.anchor}\n${content}\n${parts[1]}`.slice(1, -1);
    }
    return { page_id: "r" };
  }, async () => {}).page("r");
  return { ...list, calls, text: () => text.split("\n").filter(Boolean) };
}
const link = (u: string) => `[${u.replace(/_/g, "\\_")}](${u})`;
const start = `(Finished) Papers: 99

# MCP

${link("https://a.b/mcp")}

- same
- same

# Mooncake\\_2

${link("https://arxiv.org/pdf/2407.1v2")}

<ul>
<li>
old
</li>
<li></li>
</ul>

# With a post

${link("https://blog.x/post")}

${link("https://arxiv.org/abs/2500.9")}

- same

## Later

# Next {color="blue"}
${link("https://c.d")}

<p />`;
const entry = { title: "My title", url: "https://arxiv.org/abs/2407.1", points: ["one", "two"] };

describe("the reading list", () => {
  it("is every heading with a link under it, newest first", async () => {
    expect((await page(start).list()).map((p) => [p.title, p.url, p.started])).toEqual([
      ["Next", "https://c.d", false], ["With a post", "https://arxiv.org/abs/2500.9", false], ["Mooncake_2", "https://arxiv.org/pdf/2407.1v2", true], ["MCP", "https://a.b/mcp", false],
    ]);
  });
  it("gives a paper the same id when its link is written another way", async () => {
    const id = async (u: string) => (await page(`# T\n${link(u)}`).list())[0]!.id;
    expect(await id("https://arxiv.org/pdf/2407.1v2")).toBe(await id("http://www.arxiv.org/abs/2407.1"));
    expect(await id("https://a.b/1")).not.toBe(await id("https://a.b/2"));
  });
  it("skips code, headings with no link, and a paper listed twice", () => {
    const s = sections(bodyOf("# A\nwords\n# B\nhttps://b.c\n```\n# https://no\nhttps://no.no\n```\n## Notes\n- https://x.y"));
    expect(s.map((x) => x.title)).toEqual(["B"]);
  });
  it("turns Notion's Markdown into words", () => {
    expect(plain('**A** \\*B\\* [C](https://d.e) <mention-page url="x">F</mention-page> snake_case {color="red"}')).toBe("A *B* C F snake_case");
  });
});

describe("saving to Notion", () => {
  it("adds under the paper, above the bullet left empty", async () => {
    const p = page(start);
    expect(await p.save(entry)).toEqual({ under: "Mooncake_2", added: "points" });
    const t = p.text(), at = t.indexOf("old");
    expect(t.slice(at - 1, at + 5)).toEqual(["<li>", "old", "</li>", "- one", "- two", "<li></li>"]);
  });
  it("finds the right place when other papers have the same notes", async () => {
    const p = page(start);
    await p.save({ ...entry, url: "https://blog.x/post" });
    expect(p.text().join("\n")).toContain("- same\n## Later\n- one\n- two\n# Next");
    const q = page(start);
    await q.save({ ...entry, title: "mcp", url: "https://new.link" });
    expect(q.text().join("\n")).toContain("- same\n- same\n- one\n- two\n# Moon");
  });
  it("adds after the notes under a bullet, not inside them", async () => {
    const p = page(`# A\n${link("https://a.b")}\n- top\n\t- inner\n\n# B\n${link("https://b.c")}`);
    await p.save({ ...entry, url: "https://a.b" });
    expect(p.calls.at(-1)!.args.position.anchor).toBe("- top");
  });
  it("starts a new entry at the end, and keeps what you typed as words", async () => {
    const p = page(start);
    await p.save({ title: "New [x]", url: "https://new.link/a_(b).pdf", points: ["*a* <b> $1\nmore"] });
    expect(p.text().slice(-3)).toEqual(["# New \\[x\\]", "[https://new.link/a\\_(b).pdf](https://new.link/a_%28b%29.pdf)", "- \\*a\\* \\<b\\> \\$1 more"]);
    expect((await p.list())[0]).toMatchObject({ title: "New [x]" });
  });
  it("only ever reads and inserts", async () => {
    const p = page(start);
    await p.list(); await p.save(entry); await p.save({ ...entry, title: "Z", url: "https://z.z" });
    for (const c of p.calls) expect(c.name === "notion-fetch" || (c.name === "notion-update-page" && c.args.command === "insert_content")).toBe(true);
  });
  it("tries another way of naming the spot only when Notion refused the first", async () => {
    let n = 0;
    const p = page(start, (name) => (name === "notion-update-page" && n++ === 0 ? new McpError("no", true, "validation_error") : null));
    // This page is stricter than the real one about whole lines, so only the calls matter.
    await p.save(entry);
    expect(p.calls.filter((c) => c.name === "notion-update-page").map((c) => c.args.position.anchor)).toEqual(["<li>\nold\n</li>", "old"]);
    const q = page(start, (name) => (name === "notion-update-page" ? new McpError("gone", false) : null));
    await expect(q.save(entry)).rejects.toThrow("didn't confirm");
    expect(q.calls.filter((c) => c.name === "notion-update-page")).toHaveLength(1);
  });
  it("waits for a save that Notion finishes in the background", async () => {
    let n = 0;
    const p = page(start, (name) => (name === "notion-update-page" ? { object: "async_task", id: "t", status: "queued", poll_after_seconds: 1 } : name === "notion-get-async-task" ? { object: "async_task", id: "t", status: ++n < 3 ? "queued" : "succeeded" } : null));
    expect(await p.save(entry)).toMatchObject({ added: "points" });
    expect(n).toBe(3);
  });
  it("reads page ids, only from Notion's own links", () => {
    expect(pageIdOf("https://app.notion.com/p/Notes-0123456789abcdef0123456789abcdef?source=copy_link")).toBe("0123456789abcdef0123456789abcdef");
    expect(pageIdOf("https://notion.so.evil.com/0123456789abcdef0123456789abcdef")).toBeNull();
    expect(pageIdOf("reading list")).toBeNull();
    expect(sameLink("https://www.a.b/P.pdf#page=2")).toBe(sameLink("https://a.b/p.pdf/"));
  });
});
