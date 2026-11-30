import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { articleDetails, publishInterlinkedEdition, stageInterlinkedEdition } from "../lib/server/interlinked-daily-edition";

const date = new Date("2026-11-29T14:05:00Z");
const source = "https://huggingface.co/blog/example-lab/assistant-evaluation";
const free = "interlinked-free-2026-11-29";
const premium = "interlinked-premium-2026-11-29";
const release = {
  slug: free, status: "published", published_at: date.toISOString(),
  subject: "Assistant evaluation", insights: [`Evidence. [Source](${source})`],
};

function fixture(existing: object[] = [], previous: object[] = []) {
  const queries: URL[] = [];
  const writes: string[] = [];
  const rows = [...existing];
  const client = createClient("https://database.test", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      queries.push(url);
      if (init?.method === "POST") {
        writes.push(String(init.body));
        rows.push(...JSON.parse(String(init.body)));
        return new Response(null, { status: 201 });
      }
      const data = url.searchParams.has("or") ? previous : rows;
      return Response.json(data);
    } },
  });
  return { client, queries, writes };
}

const article = [
  "The first evaluation checks an assistant's answer against a dated policy document with a revision number and a recorded expected result.",
  "A second evaluation repeats the same question after the policy changes and checks whether the answer includes the new date and the revised limit.",
];

const articleEvidence = (html: string, title: string) => articleDetails(html, title, source).evidence;

test("extracts article paragraphs and excludes repeated text, navigation, and page chrome", () => {
  const nav = "Navigation and product recommendations that look like article text belong outside the source packet.";
  const html = `<main><h1>The article title</h1><p>${nav}</p><article><nav><p>${nav}</p></nav><p>${article[0]}</p><p>${article[0]}</p>
    <p><a href="/elsewhere">${nav}</a></p><p>${article[1]}</p><aside><p>${nav}</p></aside></article></main>`;
  assert.deepEqual(articleEvidence(html, "The article title"), article);
  assert.deepEqual(articleEvidence(html, "Unrelated home page"), []);
  assert.deepEqual(articleEvidence(`<h1>Heading</h1><nav><p>${article[0]}</p><p>${article[1]}</p></nav>`, "Heading"), []);
  assert.deepEqual(articleEvidence("<article><h1>Heading</h1><p>A headline and a signup.</p></article>", "Heading"), []);
});

test("completed pairs are idempotent and an editorial draft blocks the entire pair", async t => {
  const noFetch = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected source request"); });
  const complete = fixture([release, { ...release, slug: premium }]);
  assert.equal((await publishInterlinkedEdition(complete.client, date)).skipped, true);
  const draft = fixture([{ ...release, status: "draft", published_at: null }]);
  await assert.rejects(publishInterlinkedEdition(draft.client, date), /editorial draft/);
  assert.deepEqual([...complete.writes, ...draft.writes], []);
  assert.equal(noFetch.mock.callCount(), 0);
});

const rss = `<rss><channel><item><title>A new evaluation for AI assistant document retrieval</title>
  <description>The evaluation dataset measures citation errors by policy version.</description>
  <link>${source}</link><pubDate>Fri, 27 Nov 2026 12:00:00 GMT</pubDate></item></channel></rss>`;

test("a current RSS entry with no readable article body produces no issue", async t => {
  let fetchedBody = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === source) {
      assert.notEqual(init?.method, "HEAD");
      fetchedBody = true;
      return new Response("<main><h1>Read more</h1></main>", { headers: { "content-type": "text/html" } });
    }
    return new Response(rss);
  });
  const db = fixture();
  await assert.rejects(publishInterlinkedEdition(db.client, date), /readable body/);
  assert.equal(fetchedBody, true);
  assert.deepEqual(db.writes, []);
});

test("previous Premium citations prevent republication when the Free story had a different title", async t => {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    requests.push(String(input));
    return new Response(rss);
  });
  const db = fixture([], [{ ...release, slug: "interlinked-premium-2026-11-27" }]);
  await assert.rejects(publishInterlinkedEdition(db.client, date), /No fresh, unused/);
  assert.ok(db.queries.some(url => url.searchParams.get("or")?.includes("slug.like.interlinked-premium-")));
  assert.ok(!requests.includes(source));
  assert.deepEqual(db.writes, []);
});

const draft = {
  evidence: ["a dated policy document with a revision number", "includes the new date and the revised limit"],
  free: {
    subject: "Which policy version did the assistant use?",
    intro: "The evaluation asks the same question twice, once before a policy revision and once afterward.",
    insights: ["Pairing the revision number with the answer makes a stale response visible.",
      "A correct answer on the first attempt alone leaves the document update untested."],
    power_move: "Record the expected answer alongside its policy date.",
    closing: "",
  },
  premium: {
    subject: "How to catch a stale answer after a policy change",
    intro: "A support lead can use a two-version example to decide whether an assistant still relies on an expired limit.",
    insights: ["Choose a policy whose limit has changed and keep both published versions available.",
      "Ask the same question against each version and inspect whether the answer tracks the change."],
    power_move: "Use the revised limit as a pass condition for the second question.",
    closing: "", exclusive_insight: "A correct number paired with the old date still gives the reviewer ambiguous evidence.",
    ai_recommendation: "Require the reviewer to confirm the revision number before accepting the updated answer.",
  },
};

test("fact-check rejection blocks both rows and a verified retry inserts one complete pair", async t => {
  const priorKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "local-test-key";
  t.after(() => {
    if (priorKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = priorKey;
  });

  let approved = false;
  let checks = 0;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === source) return new Response(`<script type="application/ld+json">{"@type":"BlogPosting","url":"${source}","author":{"name":"Ada Lee"}}</script>
      <main class="blog-content"><h1>A new evaluation for AI assistant document retrieval</h1><a href="/example-lab" title="Example Lab">Lab</a><p>${article[0]}</p><p>${article[1]}</p></main>`,
      { headers: { "content-type": "text/html" } });
    if (String(input) === "https://api.anthropic.com/v1/messages") {
      const request = JSON.parse(String(init?.body));
      const material = JSON.parse(request.messages[0].content);
      if (material.draft) checks++;
      else {
        assert.deepEqual(material.source.evidence, article);
        assert.deepEqual(material.source.authors, ["Ada Lee"]);
        assert.equal(material.source.contributor, "Example Lab");
        assert.equal(material.source.publisher, "Hugging Face");
      }
      const text = JSON.stringify(material.draft ? { approve: approved } : draft);
      return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text }] });
    }
    return new Response(rss);
  });

  const db = fixture();
  await assert.rejects(publishInterlinkedEdition(db.client, date), /could not produce a supported edition/);
  assert.deepEqual(db.writes, []);
  approved = true;
  assert.equal((await publishInterlinkedEdition(db.client, date)).skipped, false);
  assert.equal((await publishInterlinkedEdition(db.client, date)).skipped, true);
  assert.equal(checks, 2);
  assert.equal(db.writes.length, 1);
  const rows = JSON.parse(db.writes[0]);
  assert.deepEqual(rows.map((row: { slug: string }) => row.slug), [free, premium]);
  for (const row of rows) {
    assert.ok(row.insights[0].endsWith(`[Example Lab on Hugging Face · 2026-11-27](${source})`));
    assert.equal(row.send_feedback, "ais-editorial/v2");
    assert.ok(row.keywords.includes("AIS Interlinked"));
    assert.equal(row.evidence, undefined);
  }
});

test("host staging leaves reviewed rows private, preserves manual drafts and detects a changed pair", async t => {
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    if (String(input) !== source) return new Response(rss);
    return new Response(`<article><h1>A new evaluation for AI assistant document retrieval</h1><p>${article[0]}</p><p>${article[1]}</p></article>`,
      { headers: { "content-type": "text/html" } });
  });
  const writer = async (_: string, material: unknown) => material && typeof material === "object" && "draft" in material
    ? { approve: true } : draft;
  const db = fixture();
  const preview = await stageInterlinkedEdition(db.client, date, writer, { checkOnly: true });
  assert.equal(preview.status, "preview");
  assert.equal(db.writes.length, 0);
  assert.equal(preview.rows.length, 2);
  for (const row of preview.rows) {
    assert.equal(row.status, "draft");
    assert.equal(row.published_at, null);
    assert.match(String(row.send_feedback), /^ais-editorial\/v2\/ready\/[0-9a-f]{64}$/);
  }
  assert.equal(preview.rows[0].send_feedback, preview.rows[1].send_feedback);
  assert.equal((await stageInterlinkedEdition(db.client, date, writer)).status, "staged");
  assert.equal((await stageInterlinkedEdition(db.client, date, writer)).status, "already-staged");
  assert.equal(db.writes.length, 1);

  for (const initial of [[preview.rows[0]], [preview.rows[0], { ...preview.rows[1], offer: "changed promotion" }]]) {
    const changed = fixture(initial);
    await assert.rejects(stageInterlinkedEdition(changed.client, date, writer), /incomplete or changed/);
    await assert.rejects(publishInterlinkedEdition(changed.client, date), /incomplete or changed/);
    assert.equal(changed.writes.length, 0);
  }
});

test("an editor's source link with a section fragment still prevents reuse of the article", async t => {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    requests.push(String(input));
    return new Response(rss);
  });
  const db = fixture([], [{ ...release, slug: "interlinked-free-2026-11-27", insights: [`Method. [Appendix](${source}#methods)`] }]);
  await assert.rejects(publishInterlinkedEdition(db.client, date), /No fresh, unused/);
  assert.ok(!requests.includes(source));
});

test("long guest posts retain late limitations and an unrelated profile link does not establish authorship", () => {
  const title = "What this benchmark can establish";
  const body = Array.from({ length: 70 }, (_, i) =>
    `<p>Observation ${i} records the outcome of a distinct document sample from the evaluation dataset.</p>`
  ).join("");
  const limit = "Our limitation is that every validation example came from the same synthetic generator, with no real-world documents in the held-out set.";
  const html = `<script type="application/ld+json">{"@type":"BlogPosting","headline":"Unrelated story","author":{"name":"Wrong Author"}}</script>
    <main class="blog-content"><h1>${title}</h1>${body}<p>${limit}</p><a href="/example-lab" title="Other profile">Related</a></main>`;
  const details = articleDetails(html, title, source);
  assert.equal(details.evidence.length, 28);
  assert.ok(details.evidence.includes(limit));
  assert.deepEqual(details.authors, []);
  assert.equal(details.contributor, undefined);
});

test("a repeated historical opening with an appended citation blocks a differently titled draft", async t => {
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => String(input) !== source ? new Response(rss) :
    new Response(`<article><h1>A new evaluation for AI assistant document retrieval</h1><p>${article[0]}</p><p>${article[1]}</p></article>`,
      { headers: { "content-type": "text/html" } }));
  const previous = { slug: "interlinked-premium-2026-11-27", subject: "An earlier issue with another title", insights: [],
    intro: draft.free.intro + " [Source](https://huggingface.co/earlier)", power_move: "An earlier action" };
  const db = fixture([], [previous]);
  let attempts = 0;
  const writer = async (_: string, material: unknown) => {
    attempts++;
    const message = JSON.stringify(material);
    assert.ok(message.includes(previous.subject));
    assert.ok(!message.includes(previous.power_move));
    return draft;
  };
  await assert.rejects(stageInterlinkedEdition(db.client, date, writer), /could not produce a supported edition/);
  assert.equal(attempts, 1);
  assert.equal(db.writes.length, 0);
});
