// Helpers for the art trends Q&A hook (pb_hooks/art_trends.pb.js).
// This file has no .pb.js suffix, so PocketBase doesn't load it as a hook on
// its own; the route handler require()s it.

const DEFAULT_BASE_URL = "https://api.anthropic.com";
const API_VERSION = "2026-10-21";
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const DEFAULT_MODEL = "claude-opus-5-5";

const MAX_QUESTION_CHARS = 1000;
const MAX_HISTORY_TURNS = 10; // user + assistant messages kept from the client
const MAX_HISTORY_CHARS = 4000; // per earlier message
const MAX_CONTINUATIONS = 3; // pause_turn resumes per question
const REQUEST_TIMEOUT_SECONDS = 110;

// Per-IP limit. Stored in $app.store(), which is shared by every handler
// runtime but lives in memory, so it resets when PocketBase restarts.
const RATE_LIMIT_MAX = 12;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

function systemPrompt() {
  const today = new Date().toISOString().slice(0, 10);
  return [
    "You are the art trends guide for CanvasMarket, an artist-run gallery and print shop.",
    "Visitors ask you about what is happening in the art world right now: movements and styles gaining attention,",
    "major exhibitions, biennials and art fairs, auction and market news, emerging artists, materials and techniques,",
    "and how technology is changing how art is made and sold.",
    "",
    `Today's date is ${today}. Treat anything you remember from training as possibly out of date:`,
    "use web search for any question about recent or current events, and prefer sources from the last 12 months.",
    "Favor reputable art-world sources (museum and gallery sites, established art publications, auction houses).",
    "",
    "Answer in plain prose of two to four short paragraphs, or a short list when the visitor asks for one.",
    "Say when sources disagree or when something is reported but not confirmed. Do not invent artists, shows, prices or dates.",
    "If a question has nothing to do with art, artists, collecting or the art market, say briefly that you only cover art-world trends.",
  ].join("\n");
}

function validateInput(body) {
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) {
    return { error: "Please enter a question." };
  }
  if (question.length > MAX_QUESTION_CHARS) {
    return { error: `Please keep questions under ${MAX_QUESTION_CHARS} characters.` };
  }

  const history = Array.isArray(body.history) ? body.history : [];
  const messages = [];
  for (const entry of history.slice(-MAX_HISTORY_TURNS)) {
    if (!entry || (entry.role !== "user" && entry.role !== "assistant")) continue;
    if (typeof entry.content !== "string" || !entry.content.trim()) continue;
    const content = entry.content.slice(0, MAX_HISTORY_CHARS);
    // The API needs alternating roles, starting with the user.
    if (messages.length === 0 && entry.role !== "user") continue;
    const last = messages[messages.length - 1];
    if (last && last.role === entry.role) {
      last.content = content;
    } else {
      messages.push({ role: entry.role, content });
    }
  }
  if (messages.length && messages[messages.length - 1].role === "user") {
    messages.pop();
  }
  messages.push({ role: "user", content: question });

  return { messages };
}

function allowRequest(store, ip) {
  const key = `art-trends:rate:${ip || "unknown"}`;
  const now = Date.now();
  const saved = String(store.get(key) || "");
  let [count, windowStart] = saved.split(":").map(Number);

  if (!windowStart || now - windowStart > RATE_LIMIT_WINDOW_MS) {
    count = 0;
    windowStart = now;
  }
  if (count >= RATE_LIMIT_MAX) {
    return false;
  }
  store.set(key, `${count + 1}:${windowStart}`);
  return true;
}

function callApi(apiKey, payload) {
  const baseUrl = ($os.getenv("ANTHROPIC_BASE_URL") || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const res = $http.send({
    url: `${baseUrl}/v1/messages`,
    method: "POST",
    timeout: REQUEST_TIMEOUT_SECONDS,
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": API_VERSION,
      "anthropic-beta": FALLBACK_BETA,
    },
    body: JSON.stringify(payload),
  });

  if (res.statusCode !== 200) {
    const detail = res.json && res.json.error ? res.json.error.message : toString(res.body);
    const err = new Error(`Claude API ${res.statusCode}: ${detail}`);
    err.status = res.statusCode === 429 || res.statusCode === 529 ? 503 : 502;
    if (err.status === 503) {
      err.userMessage = "The art trends assistant is busy. Please try again in a minute.";
    }
    throw err;
  }
  return res.json;
}

function askClaude(apiKey, messages) {
  const model = $os.getenv("ART_TRENDS_MODEL") || DEFAULT_MODEL;
  const convo = messages.slice();
  const pausedContent = [];
  let response = null;

  for (let attempt = 0; attempt <= MAX_CONTINUATIONS; attempt++) {
    response = callApi(apiKey, {
      model,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      // On a policy decline, the API re-runs the request on a fallback model.
      fallbacks: "default",
      system: systemPrompt(),
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }],
      messages: convo,
    });

    if (response.stop_reason !== "pause_turn") break;
    // The server-side search loop paused; send its work back so it resumes.
    // Consecutive assistant messages are merged by the API into one turn.
    convo.push({ role: "assistant", content: response.content });
    pausedContent.push(...(response.content || []));
  }

  if (response.stop_reason === "refusal") {
    const err = new Error("Claude declined the request");
    err.status = 422;
    err.userMessage = "The assistant can't help with that question. Try asking about art trends, artists or exhibitions.";
    throw err;
  }

  const { answer, sources } = collectAnswer(pausedContent.concat(response.content || []));
  if (!answer) {
    const err = new Error(`Empty answer (stop_reason=${response.stop_reason})`);
    err.status = 502;
    throw err;
  }

  return { answer, sources, model: response.model };
}

// Joins the text blocks and gathers the web pages Claude cited.
function collectAnswer(content) {
  let answer = "";
  const sources = [];
  const seen = {};

  for (const block of content) {
    if (block.type !== "text") continue;
    answer += block.text;
    for (const citation of block.citations || []) {
      if (!citation.url || seen[citation.url]) continue;
      seen[citation.url] = true;
      sources.push({ title: citation.title || citation.url, url: citation.url });
    }
  }

  return { answer: answer.trim(), sources };
}

module.exports = {
  allowRequest,
  askClaude,
  collectAnswer,
  validateInput,
};
