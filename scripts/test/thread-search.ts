import assert from "node:assert/strict";
import { searchTextSections } from "../../src/lib/textSearch.ts";

const messages = [
  { id: "source", content: "İ\n\n" + String.raw`Here is $\alpha + 1$. Here is $\alpha + 1$ again.` },
  { id: "user", content: "How does ALPHA differ?" },
  { id: "assistant", content: "The original alpha is a parameter." },
];

const prose = searchTextSections(messages, " ALPHA ", 300);
assert.equal(prose.total, 4);
assert.deepEqual(
  prose.matches.map(({ section, occurrence }) => [section.id, occurrence]),
  [["source", 0], ["source", 1], ["user", 0], ["assistant", 0]],
);
assert.equal(prose.matches[0].index, messages[0].content.indexOf("alpha"));
assert.match(prose.matches[0].snippet, /Here is/);

const math = searchTextSections(messages, String.raw`\alpha + 1`, 1);
assert.equal(math.total, 2);
assert.equal(math.matches.length, 1);
assert.equal(math.truncated, true);
assert.equal(math.matches[0].length, String.raw`\alpha + 1`.length);
assert.equal(searchTextSections(messages, "   ", 300).total, 0);
assert.equal(searchTextSections(messages, "[.]", 300).total, 0);
console.log("Thread search returns capped, literal matches with stable message offsets.");
