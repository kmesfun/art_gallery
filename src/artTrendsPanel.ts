import { TrendsConversation, type TrendsAnswer } from "./artTrends";

// Renders the "Ask about art trends" panel into any element with
// id="art-trends". Both pages import this module.

const SUGGESTIONS = [
  "What styles are collectors paying attention to this year?",
  "Which exhibitions are people talking about right now?",
  "How are artists using AI in their work lately?",
];

export function mountArtTrendsPanel(root: HTMLElement): void {
  const conversation = new TrendsConversation();
  let pending: AbortController | null = null;

  root.classList.add("trends-panel");
  root.innerHTML = `
    <div class="trends-log" aria-live="polite"></div>
    <div class="trends-suggestions"></div>
    <form class="trends-form">
      <label class="visually-hidden" for="trends-question">Your question</label>
      <textarea id="trends-question" rows="2" maxlength="1000"
        placeholder="Ask about recent trends in the art world..." required></textarea>
      <div class="trends-actions">
        <button class="btn btn-text trends-reset" type="button" hidden>New conversation</button>
        <button class="btn trends-submit" type="submit">Ask</button>
      </div>
    </form>
  `;

  const log = root.querySelector(".trends-log") as HTMLDivElement;
  const suggestions = root.querySelector(".trends-suggestions") as HTMLDivElement;
  const form = root.querySelector(".trends-form") as HTMLFormElement;
  const input = root.querySelector("#trends-question") as HTMLTextAreaElement;
  const submit = root.querySelector(".trends-submit") as HTMLButtonElement;
  const resetBtn = root.querySelector(".trends-reset") as HTMLButtonElement;

  SUGGESTIONS.forEach((text) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "trends-chip";
    chip.textContent = text;
    chip.addEventListener("click", () => {
      input.value = text;
      form.requestSubmit();
    });
    suggestions.appendChild(chip);
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  resetBtn.addEventListener("click", () => {
    pending?.abort();
    conversation.reset();
    log.innerHTML = "";
    suggestions.hidden = false;
    resetBtn.hidden = true;
    input.focus();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || pending) return;

    suggestions.hidden = true;
    resetBtn.hidden = false;
    log.querySelectorAll(".is-error").forEach((el) => el.remove());
    const asked = appendMessage(log, "user", escapeHtml(question));
    const thinking = appendMessage(log, "assistant", "Searching recent sources&hellip;");
    thinking.classList.add("is-loading");

    input.value = "";
    setBusy(true);
    pending = new AbortController();

    try {
      const result = await conversation.ask(question, pending.signal);
      thinking.classList.remove("is-loading");
      thinking.innerHTML = renderAnswer(result);
    } catch (error) {
      if (isAbort(error)) {
        asked.remove();
        thinking.remove();
      } else {
        // The question goes back in the box, so drop its bubble to avoid a
        // duplicate when it's sent again.
        asked.remove();
        console.error(error);
        thinking.classList.remove("is-loading");
        thinking.classList.add("is-error");
        thinking.textContent = readError(error);
        input.value = question;
      }
    } finally {
      pending = null;
      setBusy(false);
      log.scrollTop = log.scrollHeight;
    }
  });

  function setBusy(busy: boolean): void {
    submit.disabled = busy;
    submit.textContent = busy ? "Thinking..." : "Ask";
  }
}

function appendMessage(log: HTMLElement, role: "user" | "assistant", html: string): HTMLDivElement {
  const message = document.createElement("div");
  message.className = `trends-message trends-${role}`;
  message.innerHTML = html;
  log.appendChild(message);
  log.scrollTop = log.scrollHeight;
  return message;
}

function renderAnswer(result: TrendsAnswer): string {
  const body = renderText(result.answer);
  if (!result.sources.length) return body;

  const links = result.sources
    .slice(0, 6)
    .map((source) => {
      const url = safeUrl(source.url);
      if (!url) return "";
      return `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a></li>`;
    })
    .join("");

  return `${body}<div class="trends-sources"><p>Sources</p><ul>${links}</ul></div>`;
}

// Small, safe subset of Markdown: paragraphs, "-" lists and **bold**.
function renderText(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
      if (lines.length && lines.every((line) => /^[-*•]\s+/.test(line))) {
        const items = lines.map((line) => `<li>${inline(line.replace(/^[-*•]\s+/, ""))}</li>`).join("");
        return `<ul>${items}</ul>`;
      }
      return `<p>${lines.map(inline).join("<br />")}</p>`;
    })
    .join("");
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/^#{1,6}\s+/, "")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

function safeUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function isAbort(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { isAbort?: boolean }).isAbort);
}

function readError(error: unknown): string {
  const response = (error as { response?: { message?: string } } | null)?.response;
  return response?.message || "Something went wrong. Please try again.";
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const panelRoot = document.getElementById("art-trends");
if (panelRoot) {
  mountArtTrendsPanel(panelRoot);
}
