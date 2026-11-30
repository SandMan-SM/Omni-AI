import assert from "node:assert/strict";
import { test } from "node:test";
import { editorialUsefulness, readEditorialDraft, writeEdition, type SourcePacket } from "../lib/server/interlinked-editorial";

const source: SourcePacket = {
  title: "Testing offline captions", description: "", publisher: "Example", url: "https://example.org/captions",
  published: new Date("2026-11-20"),
  evidence: [
    "The offline captioner dropped the speaker name whenever the recording began halfway through a sentence.",
    "Supplying the preceding sentence restored the speaker label on the same recording.",
  ],
};
const draft = {
  evidence: source.evidence,
  free: {
    subject: "Why a clipped recording lost its speaker label",
    intro: "In this captioning test, clipping the start of the recording changed who appeared to be speaking.",
    insights: ["The speaker name disappeared when the clip began mid-sentence.", "Restoring the preceding sentence also restored the missing label."],
    power_move: "Listen to the beginning of the clip before assigning a quote to a speaker.", closing: "",
  },
  premium: {
    subject: "Where to cut audio for a caption handoff",
    intro: "A transcript editor choosing clip boundaries can check whether the speaker identity survives the cut.",
    insights: ["Keep a full-sentence version alongside a mid-sentence cut from the same recording.", "Compare the speaker labels in the two outputs before delivering the excerpt."],
    power_move: "Have the editor flag changes in attribution at the first cut.", closing: "",
    exclusive_insight: "An unchanged transcript can still name the wrong speaker.",
    ai_recommendation: "If attribution changes, keep the extra sentence through the captioning stage.",
  },
};

test("only supported, distinct editorial copy can leave the writer", () => {
  const pair = readEditorialDraft(draft, source, []);
  assert.deepEqual(pair, { free: draft.free, premium: draft.premium });
  assert.equal(readEditorialDraft({ ...draft, evidence: [...source.evidence, "A sentence from a different report entirely."] }, source, []), null);
  assert.equal(readEditorialDraft({ ...draft, evidence: [source.evidence[0], source.evidence[0]] }, source, []), null);
  assert.equal(readEditorialDraft(draft, source, [draft.free.subject]), null);
  assert.equal(readEditorialDraft(draft, source, [], [draft.free.intro]), null);
  assert.equal(readEditorialDraft(draft, source, [], [draft.premium.power_move]), null);
  assert.equal(readEditorialDraft({ ...draft, premium: { ...draft.premium, intro: draft.free.intro } }, source, []), null);
  assert.equal(editorialUsefulness({ title: "Upcoming webinar on AI research", description: "Model evaluation" }), 0);
});

test("an independent rejection withholds an otherwise well-formed draft", async t => {
  const original = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "local-test";
  t.after(() => { if (original === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = original; });
  const outputs = [draft, { approve: false }];
  const provider = t.mock.method(globalThis, "fetch", async () => Response.json({
    stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(outputs.shift()) }],
  }));
  assert.equal(await writeEdition(source, []), null);
  assert.equal(provider.mock.callCount(), 2);
});
