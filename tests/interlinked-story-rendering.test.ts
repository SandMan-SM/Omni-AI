import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InterlinkedStoryBody } from "../components/newsletter/interlinked-story-body";
import { renderInterlinkedEditorialEmail } from "../lib/server/interlinked-editorial-email";

const citation = "https://huggingface.co/blog/example-release";
const unsubscribe = "https://interlinked.news/api/reader/unsubscribe?token=example";
const issue = {
  free_slug: "interlinked-free-2026-11-29",
  send_feedback: "ais-editorial/v2",
  subject: "Which jobs can use the new runner?",
  intro: "The runner now accepts small image batches.",
  insights: [`The limit applies per batch. [Release note](${citation})`, "A queue of larger images still needs to be split."],
  power_move: null,
  closing: "Measure the largest batch your team expects to queue.",
};

test("the reported email preserves the public story, inline evidence and optional closing in both formats", () => {
  const mail = renderInterlinkedEditorialEmail(issue, unsubscribe);
  assert.equal(mail.subject, issue.subject);
  for (const part of [mail.html, mail.text]) {
    assert.ok(part.includes(issue.intro));
    assert.ok(part.includes("The limit applies per batch."));
    assert.ok(part.includes("A queue of larger images"));
    assert.ok(part.includes(issue.closing));
    assert.ok(part.includes(citation));
    assert.ok(part.includes(issue.free_slug));
    assert.ok(part.includes(unsubscribe));
    assert.doesNotMatch(part, /Try it today|Power Move|Primary sources/);
  }
  assert.match(mail.html, /<a href="https:\/\/huggingface\.co\/blog\/example-release"[^>]*>Release note<\/a>/);
  assert.ok(mail.text.indexOf("Release note") < mail.text.indexOf("A queue of larger images"));
});

test("reported mail rejects missing source, an unapproved citation or a missing story before sending", () => {
  for (const insights of [[], ["Generic copy."], ["[Other](https://example.org/missing)"], ["[Broken](javascript:alert(1))"]]) {
    assert.throws(() => renderInterlinkedEditorialEmail({ ...issue, insights }, unsubscribe), /Interlinked issue/);
  }
});

test("previous issues still render their premium lesson and source list", () => {
  const mail = renderInterlinkedEditorialEmail({
    ...issue, send_feedback: "ais-editorial/v1/workflow", power_move: "Compare both runs.",
    insights: [issue.insights[0], "For a support lead.", "Take a sample.", "Try the runner.", "Check the results."],
  }, unsubscribe);
  assert.match(mail.text, /Try it today\n\nFor a support lead\.\n\n1\. Take a sample\./);
  assert.match(mail.text, /3\. Check the results\./);
  assert.match(mail.text, /Primary sources/);
  assert.ok(mail.html.includes(citation));
  assert.ok(!mail.text.includes(issue.closing));
});

test("the web brief preserves distinct premium analysis, a recommendation and its limitations", () => {
  const markup = renderToStaticMarkup(createElement(InterlinkedStoryBody, {
    insights: issue.insights, powerMove: "", closing: issue.closing,
    analysis: "Batch size changes the cost of a retry.", recommendation: "Try one batch with a deliberately delayed image.",
  }));
  for (const part of [citation, "Batch size changes", "deliberately delayed image", issue.closing]) assert.ok(markup.includes(part));
  assert.doesNotMatch(markup, /Power Move|Today’s Key Insights|Premium Insights/);
});
