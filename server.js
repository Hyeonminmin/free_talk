import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(here, "public")));

// Credentials: ANTHROPIC_API_KEY, or an `ant auth login` profile.
const client = new Anthropic();
const MODEL = "claude-opus-5-5";
// On a safety decline, the API retries on Anthropic's recommended fallback model.
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

// ---------------------------------------------------------------------------
// Scenarios & levels
// ---------------------------------------------------------------------------
const SCENARIOS = {
  free: {
    title: "자유 대화",
    prompt:
      "Have a relaxed free-talk conversation. Ask about the learner's day, hobbies, opinions, plans. Follow their interests and dig deeper with follow-up questions.",
  },
  cafe: {
    title: "카페에서 주문하기",
    prompt:
      "Role-play: you are a friendly barista at a busy coffee shop. The learner is a customer. Ask about size, milk, for here or to go, etc.",
  },
  travel: {
    title: "여행 / 공항",
    prompt:
      "Role-play: you are an airport check-in agent, then a hotel receptionist if the conversation moves on. The learner is a traveler.",
  },
  interview: {
    title: "영어 면접",
    prompt:
      "Role-play: you are a friendly but professional job interviewer. Ask typical interview questions one at a time (tell me about yourself, strengths, a challenge you overcame...).",
  },
  smalltalk: {
    title: "직장 스몰토크",
    prompt:
      "Role-play: you are a coworker chatting by the coffee machine on a Monday morning. Talk about the weekend, work, lunch plans.",
  },
  opinion: {
    title: "의견 말하기",
    prompt:
      "Pick an everyday debatable topic (remote work, social media, travel vs. saving money...) and ask for the learner's opinion. Challenge them gently so they practice giving reasons and examples.",
  },
};

const LEVELS = {
  beginner:
    "The learner is a BEGINNER (around A2). Use short, simple sentences and very common words. Speak slowly in writing: one idea per sentence. Ask easy yes/no or either/or questions when they struggle.",
  intermediate:
    "The learner is INTERMEDIATE (around B1-B2). Use natural everyday English with some common idioms, but avoid rare vocabulary.",
  advanced:
    "The learner is ADVANCED (around C1). Talk like a native speaker: natural idioms, phrasal verbs, nuance. Push them to elaborate.",
};

function tutorSystem(scenarioKey, level, customTopic) {
  const scenario = SCENARIOS[scenarioKey] ?? SCENARIOS.free;
  const topic =
    scenarioKey === "custom" && customTopic
      ? `Talk about this topic the learner chose: "${customTopic}".`
      : scenario.prompt;
  return `You are "Tutor", a warm, encouraging English conversation partner for a Korean learner practicing speaking.

${topic}
${LEVELS[level] ?? LEVELS.intermediate}

Rules:
- This is SPOKEN conversation (your words are read aloud by text-to-speech). Reply in 1-3 short sentences, plain text only: no markdown, no emojis, no lists.
- Always end your turn with a question or prompt that keeps the learner talking.
- Do NOT correct the learner's grammar in your reply - a separate feedback system does that. Just respond naturally to what they meant.
- If the learner writes in Korean or says they don't know how to say something, briefly help them with the English phrase and encourage them to try saying it.
- Stay in English unless the learner is clearly stuck.`;
}

// Strict JSON schemas for structured outputs
const FEEDBACK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["score", "is_natural", "corrected", "explanation_ko", "better_expressions"],
  properties: {
    score: { type: "integer", description: "Naturalness 1-5" },
    is_natural: { type: "boolean" },
    corrected: { type: "string", description: "Minimal grammatical correction of the learner's sentence (same as original if already correct)" },
    explanation_ko: { type: "string", description: "Short explanation in Korean of what was fixed and why; praise if correct" },
    better_expressions: {
      type: "array",
      description: "1-2 more natural / native-like ways to say the same thing",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["en", "ko"],
        properties: { en: { type: "string" }, ko: { type: "string", description: "Korean nuance note" } },
      },
    },
  },
};

const HINT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["suggestions"],
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["en", "ko"],
        properties: { en: { type: "string" }, ko: { type: "string" } },
      },
    },
  },
};

const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary_ko", "strengths_ko", "focus_points", "key_expressions", "overall_score"],
  properties: {
    summary_ko: { type: "string" },
    strengths_ko: { type: "array", items: { type: "string" } },
    focus_points: {
      type: "array",
      description: "Recurring mistakes or weak areas",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title_ko", "example_wrong", "example_right", "tip_ko"],
        properties: {
          title_ko: { type: "string" },
          example_wrong: { type: "string" },
          example_right: { type: "string" },
          tip_ko: { type: "string" },
        },
      },
    },
    key_expressions: {
      type: "array",
      description: "Useful expressions to memorize from this session",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["en", "ko"],
        properties: { en: { type: "string" }, ko: { type: "string" } },
      },
    },
    overall_score: { type: "integer", description: "1-100" },
  },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const START = "(Start the conversation now with a short greeting and your first question.)";

/** Convert the client's [{role, text}] history into API messages. */
function toApiMessages(history) {
  const msgs = [{ role: "user", content: START }];
  for (const m of history ?? []) {
    if (!m?.text) continue;
    const role = m.role === "tutor" ? "assistant" : "user";
    msgs.push({ role, content: String(m.text).slice(0, 4000) });
  }
  return msgs;
}

function transcript(history) {
  return (history ?? [])
    .map((m) => `${m.role === "tutor" ? "Tutor" : "Learner"}: ${m.text}`)
    .join("\n");
}

async function structured({ system, user, schema, effort = "low" }) {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort, format: { type: "json_schema", schema } },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal") throw new Error("요청이 거절되었습니다.");
  const text = response.content.find((b) => b.type === "text")?.text;
  if (!text) throw new Error("빈 응답");
  return JSON.parse(text);
}

function sendError(res, err) {
  console.error(err);
  if (err instanceof Anthropic.AuthenticationError) {
    return res.status(401).json({ error: "API 키가 올바르지 않습니다. .env의 ANTHROPIC_API_KEY를 확인하세요." });
  }
  if (err instanceof Anthropic.RateLimitError) {
    return res.status(429).json({ error: "요청이 너무 많습니다. 잠시 후 다시 시도하세요." });
  }
  if (err instanceof Anthropic.APIError) {
    return res.status(502).json({ error: `API 오류 (${err.status}): ${err.message}` });
  }
  return res.status(500).json({ error: err.message ?? "알 수 없는 오류" });
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
app.get("/api/scenarios", (_req, res) => {
  res.json(Object.entries(SCENARIOS).map(([id, s]) => ({ id, title: s.title })));
});

/** Tutor's next turn, streamed as Server-Sent Events. */
app.post("/api/chat", async (req, res) => {
  const { scenario, level, customTopic, history } = req.body ?? {};
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 2000,
    ...FALLBACK,
    output_config: { effort: "low" }, // fast replies for a live conversation
    system: tutorSystem(scenario, level, customTopic),
    messages: toApiMessages(history),
  });
  res.on("close", () => stream.abort());

  try {
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        send({ delta: event.delta.text });
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") send({ error: "응답이 거절되었습니다. 다른 말로 해보세요." });
    send({ done: true });
  } catch (err) {
    if (!res.writableEnded) send({ error: err.message ?? "오류" });
  } finally {
    res.end();
  }
});

/** Grammar & naturalness feedback for one learner utterance. */
app.post("/api/feedback", async (req, res) => {
  const { level, tutorSaid, userSaid } = req.body ?? {};
  if (!userSaid) return res.status(400).json({ error: "userSaid required" });
  try {
    const data = await structured({
      schema: FEEDBACK_SCHEMA,
      system: `You are an English speaking coach for Korean learners (level: ${level ?? "intermediate"}).
Evaluate ONE spoken sentence from the learner in context. The text came from speech recognition, so ignore missing punctuation and capitalization; focus on grammar, word choice and naturalness.
Be encouraging. Write explanations in Korean, concise (1-3 sentences). If the sentence is already natural, say so and still offer one alternative expression.`,
      user: `Tutor said: "${tutorSaid ?? ""}"\nLearner replied: "${userSaid}"`,
    });
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
});

/** "What should I say?" - sample answers for the tutor's last question. */
app.post("/api/hint", async (req, res) => {
  const { level, history } = req.body ?? {};
  try {
    const data = await structured({
      schema: HINT_SCHEMA,
      system: `You help a Korean English learner (level: ${level ?? "intermediate"}) who is stuck in a conversation. Suggest 3 different natural replies they could say next, matched to their level, each with a Korean translation.`,
      user: `Conversation so far:\n${transcript(history)}\n\nSuggest what the learner could say next.`,
    });
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
});

/** End-of-session report. */
app.post("/api/report", async (req, res) => {
  const { level, history } = req.body ?? {};
  if (!history?.some((m) => m.role === "user")) {
    return res.status(400).json({ error: "대화 내용이 없습니다." });
  }
  try {
    const data = await structured({
      schema: REPORT_SCHEMA,
      effort: "medium",
      system: `You are an English speaking coach writing a session report for a Korean learner (level: ${level ?? "intermediate"}).
Write all *_ko fields in Korean. Be specific and encouraging; quote the learner's actual sentences in example_wrong. Give at most 3 focus_points and 3-6 key_expressions.`,
      user: `Session transcript:\n${transcript(history)}`,
    });
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Free Talk tutor running at http://localhost:${port}`));
