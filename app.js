// Set this to your live App Store URL as soon as PassDeck 107 is approved:
// e.g. "https://apps.apple.com/app/id674XXXXXXX"
const APP_STORE_URL = "";

(function initAppLinks() {
  if (!APP_STORE_URL) return;
  const mainCta = document.getElementById("mainAppCta");
  const topCta = document.getElementById("topCta");
  const summaryCta = document.getElementById("summaryCta");
  const note = document.getElementById("ctaSubNote");
  [mainCta, topCta, summaryCta].forEach((el) => {
    if (el) {
      el.href = APP_STORE_URL;
      el.target = "_blank";
      el.rel = "noopener";
    }
  });
  if (mainCta) mainCta.textContent = "Download on the App Store →";
  if (note) note.textContent = "Try Pro Free for 3 Days · Cancel Anytime";
})();

// --- Tabs ---
const tabMetar = document.getElementById("tabMetar");
const tabQuiz = document.getElementById("tabQuiz");
const panelMetar = document.getElementById("panelMetar");
const panelQuiz = document.getElementById("panelQuiz");

function switchTab(which) {
  const isMetar = which === "metar";
  tabMetar.classList.toggle("active", isMetar);
  tabQuiz.classList.toggle("active", !isMetar);
  tabMetar.setAttribute("aria-selected", String(isMetar));
  tabQuiz.setAttribute("aria-selected", String(!isMetar));
  panelMetar.classList.toggle("hidden", !isMetar);
  panelQuiz.classList.toggle("hidden", isMetar);
}

tabMetar.addEventListener("click", () => switchTab("metar"));
tabQuiz.addEventListener("click", () => switchTab("quiz"));

// --- Hardened FAA Part 107 METAR Decoder (mirrors MetarDecoder.swift) ---
function parseVisibility(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "RMK") break;
    if (!t.endsWith("SM")) continue;
    const raw = t.slice(0, -2).replace(/^P/, "");
    let miles = null;
    if (raw.includes("/")) {
      const [num, den] = raw.split("/").map(Number);
      if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
        miles = num / den;
        if (i > 0 && /^\d+$/.test(tokens[i - 1])) {
          const whole = Number(tokens[i - 1]);
          if (whole >= 0 && whole <= 100) miles += whole;
        }
      }
    } else if (/^\d+$/.test(raw)) {
      const val = Number(raw);
      if (val >= 0 && val <= 100) miles = val;
    }
    if (miles !== null) {
      return { miles, text: `${t.startsWith("P") ? "Greater than " : ""}${miles} statute miles (${t})` };
    }
  }
  return null;
}

function decodeMetar(rawInput) {
  const cleaned = rawInput.trim().toUpperCase().replace(/\s+/g, " ");
  const allTokens = cleaned ? cleaned.split(" ") : [];
  const rmkIdx = allTokens.indexOf("RMK");
  const bodyTokens = rmkIdx === -1 ? allTokens : allTokens.slice(0, rmkIdx);

  let station = "—";
  let obsTime = "Not reported";
  let wind = "Not reported";
  let hasGusts = false;
  let tempDew = "Not reported";
  let altimeter = "Not reported";
  const clouds = [];
  let lowestCeiling = null;
  let lowestCloud = null;
  let hasValidSkyReport = false;
  let hasUnknownCloudHeight = false;

  const skyLabels = {
    SKC: "Sky clear",
    CLR: "Clear below 12,000 ft AGL",
    FEW: "Few clouds",
    SCT: "Scattered clouds",
    BKN: "Broken clouds (ceiling)",
    OVC: "Overcast (ceiling)",
    VV: "Vertical visibility (ceiling)"
  };

  for (const tok of bodyTokens) {
    if (station === "—" && /^[A-Z][A-Z0-9]{3}$/.test(tok) && tok !== "METAR" && tok !== "SPECI") {
      station = tok;
      continue;
    }
    if (/^\d{6}Z$/.test(tok)) {
      obsTime = `Day ${tok.slice(0, 2)} at ${tok.slice(2, 4)}:${tok.slice(4, 6)} UTC (Zulu)`;
      continue;
    }
    const windM = tok.match(/^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT$/);
    if (windM) {
      const dir = windM[1], spd = Number(windM[2]), gst = windM[3] ? Number(windM[3]) : null;
      if (dir === "000" && spd === 0) {
        wind = "Calm (0 kt)";
      } else if (dir === "VRB") {
        wind = gst ? `Variable at ${spd} kt, gusting ${gst} kt` : `Variable at ${spd} kt`;
      } else {
        wind = gst ? `From ${dir}° true at ${spd} kt, gusting ${gst} kt` : `From ${dir}° true at ${spd} kt`;
      }
      if ((gst && gst >= 18) || spd >= 18) hasGusts = true;
      continue;
    }
    if (tok === "SKC" || tok === "CLR" || tok === "CAVOK") {
      hasValidSkyReport = true;
      clouds.push(skyLabels[tok] || "Clear");
      continue;
    }
    if (tok === "///" || /^(FEW|SCT|BKN|OVC|VV)\/\/\/$/.test(tok)) {
      hasUnknownCloudHeight = true;
      clouds.push(`Indeterminate sky / cloud height (${tok})`);
      continue;
    }
    const cloudM = tok.match(/^(FEW|SCT|BKN|OVC|VV)(\d{3})(CB|TCU)?$/);
    if (cloudM) {
      hasValidSkyReport = true;
      const code = cloudM[1];
      const agl = Number(cloudM[2]) * 100;
      const suffix = cloudM[3] === "CB" ? " (Cumulonimbus)" : cloudM[3] === "TCU" ? " (Towering Cumulus)" : "";
      clouds.push(`${skyLabels[code]} at ${agl.toLocaleString()} ft AGL${suffix}`);
      if (lowestCloud === null || agl < lowestCloud) lowestCloud = agl;
      if (code === "BKN" || code === "OVC" || code === "VV") {
        if (lowestCeiling === null || agl < lowestCeiling) lowestCeiling = agl;
      }
      continue;
    }
    const tempM = tok.match(/^(M?\d{2})\/(M?\d{2})$/);
    if (tempM) {
      const parseT = (s) => (s.startsWith("M") ? -Number(s.slice(1)) : Number(s));
      tempDew = `${parseT(tempM[1])}°C / Dewpoint ${parseT(tempM[2])}°C`;
      continue;
    }
    const altM = tok.match(/^A(\d{4})$/);
    if (altM) {
      altimeter = `${(Number(altM[1]) / 100).toFixed(2)} inHg`;
      continue;
    }
  }

  const vis = parseVisibility(bodyTokens);
  const visMiles = vis ? vis.miles : null;

  // Determine Part 107 verdict (matches hardened MetarDecoder.swift)
  let category = "VFR";
  let pillText = "Meets Basic Minimums";
  let pillClass = "pill-green";
  let noticeClass = "notice-ok";
  let summary = "";

  if (visMiles === null || !hasValidSkyReport || hasUnknownCloudHeight) {
    category = "CHECK";
    pillText = "Incomplete Weather Report";
    pillClass = "pill-amber";
    noticeClass = "notice-warn";
    summary = "Visibility or cloud height is missing or indeterminate (///). Verify actual sky conditions at the control station before flying under 14 CFR § 107.51.";
  } else if (visMiles < 3.0) {
    category = "IFR";
    pillText = "Below Part 107 Visibility";
    pillClass = "pill-red";
    noticeClass = "notice-bad";
    summary = `Reported visibility (${visMiles} SM) is below the 3 SM minimum required by 14 CFR § 107.51. Part 107 flight is not legal here without a waiver.`;
  } else if (lowestCloud !== null && lowestCloud < 500) {
    category = "IFR";
    pillText = "Below Cloud Clearance";
    pillClass = "pill-red";
    noticeClass = "notice-bad";
    summary = `Lowest clouds at ${lowestCloud} ft AGL prevent maintaining the required 500 ft below clouds under 14 CFR § 107.51.`;
  } else if (lowestCloud !== null && lowestCloud < 900) {
    const maxAgl = lowestCloud - 500;
    category = "MVFR";
    pillText = `Capped at ${maxAgl} ft AGL`;
    pillClass = "pill-amber";
    noticeClass = "notice-warn";
    summary = `Visibility meets 3 SM, but clouds at ${lowestCloud} ft AGL cap maximum legal sUAS altitude at ${maxAgl} ft AGL (500 ft below clouds).`;
  } else {
    category = "VFR";
    pillText = "Meets Basic Minimums";
    pillClass = "pill-green";
    noticeClass = hasGusts ? "notice-warn" : "notice-ok";
    summary = hasGusts
      ? "Reported visibility (≥ 3 SM) and cloud bases support basic 14 CFR § 107.51 minimums, but strong winds/gusts are reported — check aircraft wind limits."
      : "Reported visibility (≥ 3 SM) and cloud bases support basic 14 CFR § 107.51 minimums up to 400 ft AGL. Verify local airspace and conditions at the control station.";
  }

  return {
    station,
    category,
    pillText,
    pillClass,
    noticeClass,
    summary,
    fields: [
      { k: "Observation Time", v: obsTime },
      { k: "Wind", v: wind },
      { k: "Visibility", v: vis ? vis.text : "Not reported" },
      { k: "Sky / Clouds", v: clouds.length ? clouds.join(" · ") : "Not reported" },
      { k: "Temp / Dewpoint", v: tempDew },
      { k: "Altimeter", v: altimeter }
    ]
  };
}

const metarInput = document.getElementById("metarInput");
const metarBadge = document.getElementById("metarBadge");
const stationTitle = document.getElementById("stationTitle");
const verdictPill = document.getElementById("verdictPill");
const verdictBanner = document.getElementById("verdictBanner");
const decodedGrid = document.getElementById("decodedGrid");

function renderMetar() {
  const res = decodeMetar(metarInput.value);
  stationTitle.textContent = res.station;
  metarBadge.textContent = res.category;
  metarBadge.className = `pill ${res.pillClass}`;
  verdictPill.textContent = res.pillText;
  verdictPill.className = `pill ${res.pillClass}`;
  verdictBanner.textContent = res.summary;
  verdictBanner.className = `notice ${res.noticeClass}`;
  decodedGrid.innerHTML = res.fields
    .map((f) => `<div class="decoded-item"><div class="decoded-k">${f.k}</div><div class="decoded-v">${f.v}</div></div>`)
    .join("");
}

metarInput.addEventListener("input", () => {
  document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  renderMetar();
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    metarInput.value = chip.dataset.metar;
    renderMetar();
  });
});

renderMetar();

// --- 10-Question Part 107 Practice Quiz ---
let quizData = [];
let qIdx = 0;
let score = 0;
let answered = false;

const quizCard = document.getElementById("quizCard");
const quizSummary = document.getElementById("quizSummary");
const quizCounter = document.getElementById("quizCounter");
const quizDomain = document.getElementById("quizDomain");
const quizProgress = document.getElementById("quizProgress");
const quizPrompt = document.getElementById("quizPrompt");
const quizOptions = document.getElementById("quizOptions");
const quizExplain = document.getElementById("quizExplain");
const explainStatus = document.getElementById("explainStatus");
const explainRef = document.getElementById("explainRef");
const explainBody = document.getElementById("explainBody");
const explainTip = document.getElementById("explainTip");
const quizNext = document.getElementById("quizNext");
const quizRestart = document.getElementById("quizRestart");
const summaryHeadline = document.getElementById("summaryHeadline");
const summarySub = document.getElementById("summarySub");
const summaryRetry = document.getElementById("summaryRetry");

function renderQuestion() {
  if (!quizData.length) return;
  const q = quizData[qIdx];
  answered = false;
  quizCard.classList.remove("hidden");
  quizSummary.classList.add("hidden");
  quizExplain.classList.add("hidden");
  quizNext.disabled = true;
  quizNext.textContent = qIdx + 1 === quizData.length ? "See Score Report →" : "Next Question →";

  quizCounter.textContent = `Question ${qIdx + 1} of ${quizData.length}`;
  quizDomain.textContent = q.domain;
  quizProgress.style.width = `${((qIdx + 1) / quizData.length) * 100}%`;
  quizPrompt.textContent = q.prompt;

  const letters = ["A", "B", "C", "D"];
  quizOptions.innerHTML = "";
  q.options.forEach((opt, idx) => {
    const btn = document.createElement("button");
    btn.className = "opt-btn";
    btn.innerHTML = `<span class="opt-letter">${letters[idx]}</span><span>${opt}</span>`;
    btn.addEventListener("click", () => selectOption(idx));
    quizOptions.appendChild(btn);
  });
}

function selectOption(chosenIdx) {
  if (answered) return;
  answered = true;
  const q = quizData[qIdx];
  const isCorrect = chosenIdx === q.correctIndex;
  if (isCorrect) score++;

  const buttons = quizOptions.querySelectorAll(".opt-btn");
  buttons.forEach((b, idx) => {
    b.disabled = true;
    if (idx === q.correctIndex) b.classList.add("correct");
    else if (idx === chosenIdx) b.classList.add("wrong");
  });

  explainStatus.textContent = isCorrect ? "Correct" : "Review Answer";
  explainStatus.className = `pill ${isCorrect ? "pill-green" : "pill-red"}`;
  explainRef.textContent = q.faaReference;
  explainBody.textContent = q.plainEnglishExplanation;
  explainTip.textContent = `Exam tip: ${q.examTip}`;
  quizExplain.classList.remove("hidden");
  quizNext.disabled = false;
}

quizNext.addEventListener("click", () => {
  if (qIdx + 1 < quizData.length) {
    qIdx++;
    renderQuestion();
  } else {
    const pct = Math.round((score / quizData.length) * 100);
    const passed = pct >= 70;
    quizCard.classList.add("hidden");
    quizSummary.classList.remove("hidden");
    summaryHeadline.textContent = `${score} / ${quizData.length} (${pct}%)`;
    summarySub.textContent = passed
      ? "Above the 70% FAA Part 107 pass line! Keep going with all 845 questions, 10 official FAA sectional charts, and timed 60-question mocks in PassDeck 107."
      : "The FAA Part 107 pass line is 70%. Practice all 845 questions with plain-English explanations, pinpoint FAA chart highlights, and AI coaching in PassDeck 107.";
  }
});

function restartQuiz() {
  qIdx = 0;
  score = 0;
  renderQuestion();
}

quizRestart.addEventListener("click", restartQuiz);
summaryRetry.addEventListener("click", restartQuiz);

fetch("questions.json")
  .then((r) => r.json())
  .then((data) => {
    quizData = data;
    renderQuestion();
  })
  .catch(() => {
    quizPrompt.textContent = "Unable to load practice questions. Please refresh.";
  });
