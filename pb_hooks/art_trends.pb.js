/// <reference path="../pb_data/types.d.ts" />

// Art trends Q&A agent.
//
// POST /api/art-trends/ask
//   body: { question: string, history?: [{ role: "user" | "assistant", content: string }] }
//   200:  { answer: string, sources: [{ title, url }], model: string }
//
// The hook calls the Claude API with the server-side web search tool, so
// answers about recent art-world trends are grounded in current sources.
// The API key never leaves the server: set ANTHROPIC_API_KEY in the
// environment that runs PocketBase (see README).
//
// PocketBase runs each handler in its own JS runtime, so shared helpers are
// loaded with require() inside the handler rather than defined at file scope.

routerAdd("POST", "/api/art-trends/ask", (e) => {
  const lib = require(`${__hooks}/art_trends/lib.js`);

  const apiKey = $os.getenv("ANTHROPIC_API_KEY");
  if (!apiKey) {
    throw new ApiError(503, "The art trends assistant is not configured on this server.", {});
  }

  if (!lib.allowRequest($app.store(), e.realIP())) {
    throw new TooManyRequestsError("You're asking a lot of questions. Please try again in a few minutes.", {});
  }

  const info = e.requestInfo();
  const parsed = lib.validateInput(info.body || {});
  if (parsed.error) {
    throw new BadRequestError(parsed.error, {});
  }

  try {
    const result = lib.askClaude(apiKey, parsed.messages);
    return e.json(200, result);
  } catch (err) {
    $app.logger().error("art-trends: request failed", "error", String(err));
    if (err && err.userMessage) {
      throw new ApiError(err.status || 502, err.userMessage, {});
    }
    throw new ApiError(502, "The art trends assistant couldn't answer right now. Please try again.", {});
  }
});
