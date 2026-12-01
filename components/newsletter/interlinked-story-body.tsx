import React from "react";
import { NewsletterSourceText } from "./source-text";

type Props = {
  insights: string[];
  powerMove?: string;
  closing?: string;
  analysis?: string;
  recommendation?: string;
};

/** Preserve every reported observation and its citation, including older editions' action notes. */
export function InterlinkedStoryBody({ insights, powerMove, closing, analysis, recommendation }: Props) {
  const blocks = [...insights, analysis, powerMove, recommendation, closing]
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
  const paragraphs = blocks.slice(0, 3);
  const notes = blocks.slice(3);
  return (
    <>
      {paragraphs.map((paragraph, index) => <p key={index}><NewsletterSourceText text={paragraph} /></p>)}
      {notes.length > 0 && (
        <ul aria-label="Further details" className="mt-5 list-disc space-y-2 pl-6">
          {notes.map((note, index) => <li key={index}><NewsletterSourceText text={note} /></li>)}
        </ul>
      )}
    </>
  );
}
