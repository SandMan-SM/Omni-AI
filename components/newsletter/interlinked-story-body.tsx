import React from "react";
import { NewsletterSourceText } from "./source-text";

type Props = {
  insights: unknown;
  powerMove: string;
  closing: string;
  analysis: string;
  recommendation: string;
};

export function InterlinkedStoryBody({ insights, powerMove, closing, analysis, recommendation }: Props) {
  const paragraphs = [...(Array.isArray(insights) ? insights : []), analysis, powerMove, recommendation, closing]
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
  return (
    <div className="mb-10 space-y-6 text-gray-200 leading-relaxed">
      {paragraphs.map((paragraph, index) => <p key={index}><NewsletterSourceText text={paragraph} /></p>)}
    </div>
  );
}
