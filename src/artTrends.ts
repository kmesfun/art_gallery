import { pb } from "./pocketbase";

// Client for the art trends Q&A hook (pb_hooks/art_trends.pb.js).

export interface TrendsSource {
  title: string;
  url: string;
}

export interface TrendsAnswer {
  answer: string;
  sources: TrendsSource[];
  model: string;
}

export interface TrendsTurn {
  role: "user" | "assistant";
  content: string;
}

const ENDPOINT = "/api/art-trends/ask";

export async function askArtTrends(
  question: string,
  history: TrendsTurn[],
  signal?: AbortSignal,
): Promise<TrendsAnswer> {
  return pb.send<TrendsAnswer>(ENDPOINT, {
    method: "POST",
    body: { question, history },
    signal,
    // Each question gets its own request; don't let the SDK cancel an
    // earlier one when a second question is sent to the same endpoint.
    requestKey: null,
  });
}

/** Holds the running conversation so follow-up questions keep their context. */
export class TrendsConversation {
  private turns: TrendsTurn[] = [];

  get history(): readonly TrendsTurn[] {
    return this.turns;
  }

  async ask(question: string, signal?: AbortSignal): Promise<TrendsAnswer> {
    const result = await askArtTrends(question, this.turns, signal);
    this.turns.push({ role: "user", content: question });
    this.turns.push({ role: "assistant", content: result.answer });
    return result;
  }

  reset(): void {
    this.turns = [];
  }
}
