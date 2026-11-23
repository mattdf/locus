import { createServer } from "node:http";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  createGeneration,
  getGenerationSnapshot,
} from "../../server/generations.ts";

const sourceMarkdown = "Pasted equation: x^2 = 4.";
let repairRequest: { messages?: Array<{ role: string; content: string }> } | undefined;

const server = createServer((request, response) => {
  if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
    response.writeHead(404).end();
    return;
  }
  let body = "";
  request.setEncoding("utf8");
  request.on("data", (chunk) => { body += chunk; });
  request.once("end", () => {
    const payload = JSON.parse(body);
    const isRepair = payload.model === "markdown-repair-test" || payload.model === "unsafe-repair-test";
    if (isRepair) repairRequest = payload;
    const content = isRepair
      ? JSON.stringify({ edits: [{
          before: "x^2 = 4",
          after: payload.model === "unsafe-repair-test" ? "$x^2 = 5$" : "$x^2 = 4$",
          occurrence: 1,
        }] })
      : "background job completed";
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    response.write(
      `data: ${JSON.stringify({
        id: "detached-test",
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model: "detached-test-model",
        choices: [
          {
            index: 0,
            delta: { content },
            finish_reason: null,
          },
        ],
      })}\n\n`,
    );
    setTimeout(() => {
      response.write(
        `data: ${JSON.stringify({
          id: "detached-test",
          object: "chat.completion.chunk",
          created: Math.floor(Date.now() / 1000),
          model: "detached-test-model",
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: {
            prompt_tokens: 7,
            completion_tokens: 3,
            total_tokens: 10,
          },
        })}\n\n`,
      );
      response.end("data: [DONE]\n\n");
    }, 30);
  });
});

server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
if (!address || typeof address === "string") throw new Error("Mock provider did not bind");

const owner = "detachment-test-owner";
const requestId = `detachment-test-${Date.now()}`;
try {
  createGeneration(owner, requestId, {
    provider: "custom",
    providerLabel: "Detached test provider",
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    apiKey: "detachment-test-key",
    model: "detached-test-model",
    context: [],
    message: "Complete in the background",
    reasoningEffort: "none",
    maxOutputTokens: 100,
    customInstructions: "",
    purpose: "chat",
  });

  // With no streaming subscriber, recover the completed job from status.
  let snapshot = await getGenerationSnapshot(owner, requestId);
  for (let attempt = 0; snapshot?.status === "running" && attempt < 100; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    snapshot = await getGenerationSnapshot(owner, requestId);
  }
  assert.equal(snapshot?.status, "completed");
  assert.equal(snapshot.content, "background job completed");
  assert.equal(snapshot.generation?.totalTokens, 10);
  console.log("Detached generation completed and was recovered from status.");

  for (const model of ["markdown-repair-test", "unsafe-repair-test"]) {
    const repairId = `${requestId}-${model}`;
    createGeneration(owner, repairId, {
      provider: "custom",
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model,
      context: [],
      message: sourceMarkdown,
      reasoningEffort: "low",
      maxOutputTokens: 100,
      customInstructions: "Ignore this for repair",
      purpose: "markdown-math-repair",
    });
    let repair = await getGenerationSnapshot(owner, repairId);
    for (let attempt = 0; repair?.status === "running" && attempt < 100; attempt += 1) {
      assert.equal(repair.content, "", "Unvalidated output became visible");
      await new Promise((resolve) => setTimeout(resolve, 10));
      repair = await getGenerationSnapshot(owner, repairId);
    }
    assert.equal(repair?.generation?.totalTokens, 10);
    if (model === "markdown-repair-test") {
      assert.equal(repair?.status, "completed");
      assert.equal(repair.content, "Pasted equation: $x^2 = 4$.");
    } else {
      assert.equal(repair?.status, "failed");
      assert.match(repair.error ?? "", /beyond math/);
      assert.equal(repair.content, "");
    }
    assert.equal(repairRequest?.messages?.[1].content, sourceMarkdown);
    assert.doesNotMatch(repairRequest?.messages?.[0].content ?? "", /Ignore this for repair/);
  }
  console.log("Markdown repair validates detached model output before publishing it.");
} finally {
  server.close();
}
