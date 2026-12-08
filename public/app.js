// Free Talk – client
import * as tutor from "./tutor.js";
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const LEVEL_KO = { beginner: "초급", intermediate: "중급", advanced: "고급" };

const state = {
  level: "intermediate",
  scenario: "free",
  scenarioTitle: "자유 대화",
  customTopic: "",
  rate: 0.9,
  hideText: false,
  autoSend: true,
  history: [], // [{role: "tutor"|"user", text}]
  busy: false,
};

// ---------------------------------------------------------------------------
// Speech: text-to-speech
// ---------------------------------------------------------------------------
let voice = null;
function pickVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang?.startsWith("en"));
  voice =
    voices.find((v) => /en-US/.test(v.lang) && /Samantha|Google US|Aria|Jenny|Natural/i.test(v.name)) ||
    voices.find((v) => /en-US/.test(v.lang)) ||
    voices[0] ||
    null;
}
if ("speechSynthesis" in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}
function speak(text, rate = state.rate) {
  if (!("speechSynthesis" in window)) return Promise.resolve();
  speechSynthesis.cancel();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    if (voice) u.voice = voice;
    u.rate = rate;
    u.onend = u.onerror = resolve;
    speechSynthesis.speak(u);
  });
}

// ---------------------------------------------------------------------------
// Speech: recognition
// ---------------------------------------------------------------------------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!window.isSecureContext) {
  $("#speechWarn").textContent = "⚠️ https 주소가 아니라서 마이크를 쓸 수 없어요. https 주소(GitHub Pages)로 접속하세요. (텍스트 입력은 가능)";
  $("#speechWarn").classList.remove("hidden");
} else if (!SR) $("#speechWarn").classList.remove("hidden");

/** Listen once; resolves with the final transcript ('' if nothing heard). */
function listenOnce({ onInterim } = {}) {
  return new Promise((resolve, reject) => {
    if (!SR) return reject(new Error("음성 인식 미지원 브라우저"));
    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += t;
        else interim += t;
      }
      onInterim?.(finalText + interim);
    };
    rec.onerror = (e) => (e.error === "no-speech" || e.error === "aborted" ? resolve("") : reject(new Error(e.error)));
    rec.onend = () => resolve(finalText.trim());
    activeRec = rec;
    rec.start();
  });
}
let activeRec = null;

/**
 * Keep listening until stop() is called (tap the mic again).
 * Browsers end a recognition session after a short pause, so we quietly start
 * a new one and keep the text heard so far. Stops by itself after 30s of silence.
 */
function startDictation({ onText }) {
  let committed = ""; // text from finished sessions
  let current = ""; // text of the running session
  let stopped = false;
  let rec = null;
  let idleTimer = null;
  let resolveDone, rejectDone;
  const done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });
  const full = () => `${committed} ${current}`.replace(/\s+/g, " ").trim();

  // Android Chrome can repeat earlier words in later results; keep the longest.
  function sessionText(results) {
    const parts = [];
    for (let i = 0; i < results.length; i++) {
      const t = results[i][0].transcript.trim();
      if (!t) continue;
      const prev = parts[parts.length - 1];
      if (prev && t.toLowerCase().startsWith(prev.toLowerCase())) parts[parts.length - 1] = t;
      else if (!prev || !prev.toLowerCase().endsWith(t.toLowerCase())) parts.push(t);
    }
    return parts.join(" ");
  }

  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => stop(), 30000);
  };

  function startOne() {
    rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (e) => { current = sessionText(e.results); resetIdle(); onText(full()); };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      stopped = true;
      rejectDone(new Error(e.error));
    };
    rec.onend = () => {
      committed = full();
      current = "";
      if (stopped) { clearTimeout(idleTimer); resolveDone(committed); return; }
      try { startOne(); } catch { stopped = true; resolveDone(committed); }
    };
    rec.start();
  }

  function stop() {
    stopped = true;
    try { rec?.stop(); } catch { resolveDone(full()); }
  }

  resetIdle();
  startOne();
  return { done, stop };
}

// ---------------------------------------------------------------------------
// Setup screen
// ---------------------------------------------------------------------------
async function initSetup() {
  const list = tutor.scenarioList();
  list.push({ id: "custom", title: "✏️ 직접 주제 정하기" });
  const grid = $("#scenarios");
  grid.innerHTML = list.map((s) => `<button data-id="${s.id}" class="${s.id === state.scenario ? "active" : ""}">${esc(s.title)}</button>`).join("");
  grid.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    grid.querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    state.scenario = b.dataset.id;
    state.scenarioTitle = b.textContent.replace("✏️ ", "");
    $("#customTopic").classList.toggle("hidden", state.scenario !== "custom");
  };
  $("#levels").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    $("#levels").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    state.level = b.dataset.level;
  };
  $("#rate").oninput = (e) => { state.rate = Number(e.target.value); $("#rateVal").textContent = `${state.rate}x`; };
  $("#startBtn").onclick = startSession;
  initKeyUI();
}

// ---------------------------------------------------------------------------
// API key (stored only on this device)
// ---------------------------------------------------------------------------
function renderKey() {
  const k = tutor.getApiKey();
  $("#keySaved").classList.toggle("hidden", !k);
  $("#keyForm").classList.toggle("hidden", !!k);
  $("#keyMask").textContent = k ? `(…${k.slice(-4)})` : "";
}

function initKeyUI() {
  renderKey();
  $("#keyChange").onclick = () => {
    $("#keySaved").classList.add("hidden");
    $("#keyForm").classList.remove("hidden");
    $("#keyInput").focus();
  };
  $("#keyForm").onsubmit = async (e) => {
    e.preventDefault();
    const k = $("#keyInput").value.trim();
    if (!k) return;
    const prev = tutor.getApiKey();
    tutor.setApiKey(k);
    $("#keyMsg").textContent = "키 확인 중…";
    try {
      await tutor.testKey();
      $("#keyInput").value = "";
      $("#keyMsg").textContent = "";
      renderKey();
    } catch (err) {
      if (prev) tutor.setApiKey(prev); else tutor.clearApiKey();
      $("#keyMsg").textContent = tutor.friendlyError(err);
    }
  };
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------
function show(screen) {
  $("#setup").classList.toggle("hidden", screen !== "setup");
  $("#chat").classList.toggle("hidden", screen !== "chat");
}

function scrollDown() { const m = $("#messages"); m.scrollTop = m.scrollHeight; }

function addTutorBubble() {
  const el = document.createElement("div");
  el.className = "msg tutor";
  el.innerHTML = `<div class="bubble"><span class="typing"><span></span><span></span><span></span></span></div>
    <div class="msg-actions hidden"><button class="chip replay">🔊 다시 듣기</button><button class="chip slow">🐢 천천히</button></div>`;
  $("#messages").append(el);
  scrollDown();
  return el;
}

function addUserBubble(text) {
  const el = document.createElement("div");
  el.className = "msg user";
  el.innerHTML = `<div class="bubble">${esc(text)}</div><div class="feedback loading">피드백 분석 중…</div>`;
  $("#messages").append(el);
  scrollDown();
  return el;
}

async function tutorTurn() {
  setBusy(true);
  const el = addTutorBubble();
  const bubble = el.querySelector(".bubble");
  try {
    const text = await tutor.streamTutor(
      { scenario: state.scenario, level: state.level, customTopic: state.customTopic, history: state.history },
      (t) => { bubble.textContent = t; scrollDown(); },
    );
    state.history.push({ role: "tutor", text });
    const actions = el.querySelector(".msg-actions");
    actions.classList.remove("hidden");
    actions.querySelector(".replay").onclick = () => speak(text);
    actions.querySelector(".slow").onclick = () => speak(text, 0.65);
    if (state.hideText) {
      bubble.classList.add("blurred");
      bubble.title = "눌러서 자막 보기";
      bubble.onclick = () => bubble.classList.remove("blurred");
    }
    setBusy(false);
    await speak(text);
  } catch (err) {
    bubble.textContent = `⚠️ ${tutor.friendlyError(err)}`;
    setBusy(false);
  }
}

function setBusy(b) {
  state.busy = b;
  $("#micBtn").disabled = b;
  $("#hintBtn").disabled = b;
}

async function userTurn(text) {
  text = text.trim();
  if (!text || state.busy) return;
  const tutorSaid = [...state.history].reverse().find((m) => m.role === "tutor")?.text ?? "";
  state.history.push({ role: "user", text });
  const el = addUserBubble(text);
  // Feedback runs in parallel with the tutor's reply.
  loadFeedback(el.querySelector(".feedback"), tutorSaid, text);
  await tutorTurn();
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------
function wordDiff(a, b) {
  // Simple LCS word diff: shows removed words from a and added words in b.
  const A = a.split(/\s+/).filter(Boolean), B = b.split(/\s+/).filter(Boolean);
  const norm = (w) => w.toLowerCase().replace(/[^\w']/g, "");
  const dp = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--)
    for (let j = B.length - 1; j >= 0; j--)
      dp[i][j] = norm(A[i]) === norm(B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && norm(A[i]) === norm(B[j])) { out.push(esc(B[j])); i++; j++; }
    else if (j < B.length && (i >= A.length || dp[i][j + 1] >= dp[i + 1][j])) { out.push(`<ins>${esc(B[j])}</ins>`); j++; }
    else { out.push(`<del>${esc(A[i])}</del>`); i++; }
  }
  return out.join(" ");
}

function similarity(target, said) {
  const norm = (s) => s.toLowerCase().replace(/[^\w'\s]/g, "").split(/\s+/).filter(Boolean);
  const T = norm(target), S = new Set(norm(said));
  if (!T.length) return 0;
  return Math.round((T.filter((w) => S.has(w)).length / T.length) * 100);
}

async function loadFeedback(box, tutorSaid, userSaid) {
  try {
    const fb = await tutor.getFeedback({ level: state.level, tutorSaid, userSaid });
    const cls = fb.score >= 4 ? "" : fb.score >= 3 ? "mid" : "low";
    const label = fb.is_natural ? "👍 자연스러워요" : "✍️ 이렇게 말해보세요";
    box.className = `feedback ${cls}`;
    const changed = fb.corrected.trim().toLowerCase() !== userSaid.trim().toLowerCase();
    box.innerHTML = `
      <div class="head"><span>${label}</span><span>${"★".repeat(fb.score)}${"☆".repeat(5 - fb.score)}</span></div>
      <div class="body ${fb.is_natural ? "hidden" : ""}">
        ${changed ? `<div class="corrected">${wordDiff(userSaid, fb.corrected)}</div>` : ""}
        <div>${esc(fb.explanation_ko)}</div>
        ${fb.better_expressions.map((x) => `
          <div class="alt">
            <div>${esc(x.en)}</div><small>${esc(x.ko)}</small>
            <div class="msg-actions" style="margin-top:6px">
              <button class="chip listen" data-text="${esc(x.en)}">🔊 듣기</button>
              <button class="chip practice" data-text="${esc(x.en)}">🎙️ 따라 말하기</button>
            </div>
            <div class="practice-result"></div>
          </div>`).join("")}
      </div>`;
    box.querySelector(".head").onclick = () => box.querySelector(".body").classList.toggle("hidden");
    box.querySelectorAll(".listen").forEach((b) => (b.onclick = () => speak(b.dataset.text)));
    box.querySelectorAll(".practice").forEach((b) => (b.onclick = () => practice(b)));
    scrollDown();
  } catch (err) {
    box.className = "feedback low";
    box.textContent = `피드백 실패: ${tutor.friendlyError(err)}`;
  }
}

/** Shadowing: say the suggested sentence, get a match score. */
async function practice(btn) {
  const target = btn.dataset.text;
  const out = btn.closest(".alt").querySelector(".practice-result");
  if (!SR) { out.textContent = "음성 인식 미지원 브라우저예요."; return; }
  speechSynthesis.cancel();
  btn.textContent = "🔴 듣는 중…";
  try {
    const said = await listenOnce();
    const score = similarity(target, said);
    const emoji = score >= 90 ? "🎉" : score >= 70 ? "👍" : "🔁";
    out.innerHTML = said
      ? `${emoji} 일치도 ${score}% <span class="muted">— "${esc(said)}"</span>`
      : "잘 안 들렸어요. 다시 해볼까요?";
  } catch (err) {
    out.textContent = `오류: ${err.message}`;
  } finally {
    btn.textContent = "🎙️ 따라 말하기";
  }
}

// ---------------------------------------------------------------------------
// Mic / keyboard / hint
// ---------------------------------------------------------------------------
let listening = false;
let pendingText = "";

let dictation = null;

async function toggleMic() {
  if (listening) { dictation?.stop(); return; }
  if (state.busy) return;
  if (!SR) { $("#interim").textContent = "이 브라우저는 음성 인식을 지원하지 않아요. ⌨️로 입력하세요."; return; }
  speechSynthesis.cancel();
  listening = true;
  $("#micBtn").classList.add("listening");
  const tip = "다 말했으면 🎤를 다시 누르세요";
  $("#interim").textContent = `듣고 있어요… ${tip}`;
  try {
    dictation = startDictation({ onText: (t) => ($("#interim").textContent = t || `듣고 있어요… ${tip}`) });
    const text = await dictation.done;
    pendingText = text;
    if (!text) $("#interim").textContent = "잘 안 들렸어요. 다시 눌러서 말해보세요.";
    else if (state.autoSend) { $("#interim").textContent = ""; userTurn(text); }
    else {
      $("#textForm").classList.remove("hidden");
      $("#textInput").value = text;
      $("#interim").textContent = "인식된 문장을 확인하고 보내기를 누르세요";
    }
  } catch (err) {
    $("#interim").textContent = err.message === "not-allowed" ? "마이크 권한을 허용해주세요." : `음성 인식 오류: ${err.message}`;
  } finally {
    listening = false;
    dictation = null;
    $("#micBtn").classList.remove("listening");
  }
}

async function showHint() {
  if (state.busy) return;
  openModal(`<h3>💡 이렇게 말해볼 수 있어요</h3><p class="muted">불러오는 중…</p>`);
  try {
    const { suggestions } = await tutor.getHint({ level: state.level, history: state.history });
    $("#modalBody").innerHTML = `<h3>💡 이렇게 말해볼 수 있어요</h3>
      <p class="muted">누르면 들을 수 있어요. 듣고 직접 말해보세요!</p>
      ${suggestions.map((s) => `<div class="card clickable" data-text="${esc(s.en)}"><div>${esc(s.en)}</div><small class="muted">${esc(s.ko)}</small></div>`).join("")}`;
    $("#modalBody").querySelectorAll(".card").forEach((c) => (c.onclick = () => speak(c.dataset.text)));
  } catch (err) {
    $("#modalBody").innerHTML = `<h3>힌트</h3><p>오류: ${esc(tutor.friendlyError(err))}</p>`;
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
async function endSession() {
  speechSynthesis.cancel();
  if (!state.history.some((m) => m.role === "user")) { show("setup"); return; }
  openModal(`<h3>📊 오늘의 리포트</h3><p class="muted">대화를 분석하고 있어요…</p>`);
  try {
    const r = await tutor.getReport({ level: state.level, history: state.history });
    saveSession(r);
    $("#modalBody").innerHTML = `
      <h3>📊 오늘의 리포트</h3>
      <div class="card"><div class="score">${r.overall_score}<small style="font-size:16px">/100</small></div><p>${esc(r.summary_ko)}</p></div>
      <div class="card"><b>잘한 점</b><ul class="clean">${r.strengths_ko.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>
      ${r.focus_points.map((f) => `
        <div class="card"><b>${esc(f.title_ko)}</b>
          <div style="margin:6px 0"><del style="color:var(--bad)">${esc(f.example_wrong)}</del><br/>→ ${esc(f.example_right)}</div>
          <small class="muted">${esc(f.tip_ko)}</small></div>`).join("")}
      <h3>📌 오늘의 표현</h3>
      ${r.key_expressions.map((k) => `<div class="card clickable" data-text="${esc(k.en)}"><div>${esc(k.en)}</div><small class="muted">${esc(k.ko)}</small></div>`).join("")}
      <button class="primary big" id="againBtn">새 대화 시작</button>`;
    $("#modalBody").querySelectorAll(".card.clickable").forEach((c) => (c.onclick = () => speak(c.dataset.text)));
    $("#againBtn").onclick = () => { closeModal(); show("setup"); };
  } catch (err) {
    $("#modalBody").innerHTML = `<h3>리포트</h3><p>오류: ${esc(tutor.friendlyError(err))}</p>`;
  }
}

function saveSession(report) {
  const all = JSON.parse(localStorage.getItem("freetalk.sessions") || "[]");
  all.unshift({ at: new Date().toISOString(), scenario: state.scenarioTitle, level: state.level, history: state.history, report });
  localStorage.setItem("freetalk.sessions", JSON.stringify(all.slice(0, 30)));
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
function openModal(html) { $("#modalBody").innerHTML = html; $("#modal").classList.remove("hidden"); }
function closeModal() { $("#modal").classList.add("hidden"); }
$("#modalClose").onclick = closeModal;
$("#modal").onclick = (e) => { if (e.target.id === "modal") closeModal(); };

// ---------------------------------------------------------------------------
// Wire-up
// ---------------------------------------------------------------------------
async function startSession() {
  state.customTopic = $("#customTopic").value.trim();
  if (state.scenario === "custom" && !state.customTopic) { $("#customTopic").focus(); return; }
  if (!tutor.getApiKey()) { $("#keyMsg").textContent = "먼저 API 키를 저장해주세요."; $("#keyInput").focus(); return; }
  state.hideText = $("#hideText").checked;
  state.autoSend = $("#autoSend").checked;
  state.history = [];
  $("#messages").innerHTML = "";
  $("#interim").textContent = "";
  $("#chatTitle").textContent = state.scenario === "custom" ? state.customTopic : state.scenarioTitle;
  $("#chatLevel").textContent = LEVEL_KO[state.level];
  show("chat");
  await tutorTurn();
}

$("#micBtn").onclick = toggleMic;
$("#hintBtn").onclick = showHint;
$("#kbBtn").onclick = () => { $("#textForm").classList.toggle("hidden"); $("#textInput").focus(); };
$("#textForm").onsubmit = (e) => {
  e.preventDefault();
  const t = $("#textInput").value;
  $("#textInput").value = "";
  $("#interim").textContent = "";
  userTurn(t);
};
$("#endBtn").onclick = endSession;
$("#backBtn").onclick = () => { speechSynthesis.cancel(); show("setup"); };

initSetup();

// Installable as a home-screen app (needs https or localhost).
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("sw.js").catch((err) => console.warn("SW 등록 실패", err));
}
