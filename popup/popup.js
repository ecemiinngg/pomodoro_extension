/**
 * FocusBuddy - popup.js
 * -------------------------------------------------------------
 * Popup arayüzü. State/ayarları background.js'ten mesajla alır,
 * canlı geri sayımı popup açıkken her saniye günceller.
 * Zamanlayıcı state'i her zaman background'da tutulur; popup
 * yalnızca gösterim + komut gönderme yapar.
 */

// DOM referansları
const el = {
  modeLabel: document.getElementById("modeLabel"),
  modeToggle: document.getElementById("modeToggle"),
  pomodoroPanel: document.getElementById("pomodoroPanel"),
  normalInfo: document.getElementById("normalInfo"),
  phaseBadge: document.getElementById("phaseBadge"),
  phaseEmoji: document.getElementById("phaseEmoji"),
  ringFg: document.getElementById("ringFg"),
  timer: document.getElementById("timer"),
  cycle: document.getElementById("cycle"),
  weekCount: document.getElementById("weekCount"),
  weekTime: document.getElementById("weekTime"),
  weekChart: document.getElementById("weekChart"),
  btnPauseResume: document.getElementById("btnPauseResume"),
  btnReset: document.getElementById("btnReset"),
  controls: document.getElementById("controls"),
  choiceBox: document.getElementById("choiceBox"),
  choiceA: document.getElementById("choiceA"),
  choiceB: document.getElementById("choiceB"),
  btnStartPomodoro: document.getElementById("btnStartPomodoro"),
  infoStandup: document.getElementById("infoStandup"),
  infoWater: document.getElementById("infoWater"),
  todayStat: document.getElementById("todayStat"),
  // ayarlar
  workMin: document.getElementById("workMin"),
  breakMin: document.getElementById("breakMin"),
  longBreakMin: document.getElementById("longBreakMin"),
  longBreakEvery: document.getElementById("longBreakEvery"),
  standupMin: document.getElementById("standupMin"),
  waterMin: document.getElementById("waterMin"),
  soundEnabled: document.getElementById("soundEnabled"),
  dndFullscreen: document.getElementById("dndFullscreen"),
  volume: document.getElementById("volume"),
  volumeVal: document.getElementById("volumeVal"),
  blocklist: document.getElementById("blocklist"),
  btnSaveSettings: document.getElementById("btnSaveSettings"),
  savedMsg: document.getElementById("savedMsg"),
  btnTestStandup: document.getElementById("btnTestStandup"),
  btnTestWater: document.getElementById("btnTestWater"),
  themeBtn: document.getElementById("themeBtn"),
};

// Tema: system -> light -> dark döngüsü
const THEME_ORDER = ["system", "light", "dark"];
const THEME_ICON = { system: "🌗", light: "☀️", dark: "🌙" };

function applyTheme(theme) {
  const t = THEME_ORDER.includes(theme) ? theme : "system";
  document.documentElement.setAttribute("data-theme", t);
  el.themeBtn.textContent = THEME_ICON[t];
  el.themeBtn.title = `Theme: ${t} (click to change)`;
}

let currentState = null;
let currentSettings = null;
let tickInterval = null;

// background'a mesaj gönder (promise sarmalı)
function send(action, extra = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ action, ...extra }, (resp) => {
      void chrome.runtime.lastError; // olası hatayı yut
      resolve(resp);
    });
  });
}

// mm:ss biçimlendir
function fmt(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(total / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

// Dakikayı "1h 15m" / "45m" biçimine çevir
function fmtMin(min) {
  min = Math.round(min || 0);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// background ile aynı format: "YYYY-M-D"
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// Aktif fazın toplam süresi (ms) — saat halkası oranı için
function phaseTotalMs() {
  if (!currentState || !currentSettings) return 0;
  const p = currentState.pomodoro;
  const min =
    p.phase === "work"
      ? currentSettings.workMin
      : p.phase === "longBreak"
      ? currentSettings.longBreakMin
      : currentSettings.breakMin;
  return min * 60 * 1000;
}

// Monokrom (siyah-beyaz) glyph'ler — VS15 (︎) metin sunumunu zorlar
const PHASE_EMOJI = { work: "✎︎", break: "☕︎", longBreak: "☾" };
const RING_CIRC = 2 * Math.PI * 52; // r=52

// State'e göre arayüzü çiz
function render() {
  if (!currentState || !currentSettings) return;
  const { mode, pomodoro } = currentState;
  const isPomo = mode === "pomodoro" && pomodoro.running;

  // Toggle + etiket
  el.modeToggle.checked = isPomo;
  el.modeLabel.textContent = isPomo ? "Focus Mode" : "Chill Mode";

  // Panel görünürlüğü
  el.pomodoroPanel.classList.toggle("hidden", !isPomo);
  el.normalInfo.classList.toggle("hidden", isPomo);

  // Normal mod bilgi metni
  el.infoStandup.textContent = currentSettings.standupMin;
  el.infoWater.textContent = currentSettings.waterMin;

  if (isPomo) {
    const choice = pomodoro.awaitingChoice;
    const c = pomodoro.cycleCount;
    el.cycle.textContent = `${c} ${c === 1 ? "session" : "sessions"} done`;
    // Faza göre canlı renk sınıfı
    el.pomodoroPanel.classList.remove("phase-work", "phase-break", "phase-longBreak");
    el.pomodoroPanel.classList.add("phase-" + pomodoro.phase);

    if (choice) {
      // Faz sonu seçim ekranı
      el.controls.classList.add("hidden");
      el.choiceBox.classList.remove("hidden");
      el.phaseEmoji.textContent = "✔︎";
      el.timer.textContent = "00:00";
      el.ringFg.style.strokeDasharray = RING_CIRC;
      el.ringFg.style.strokeDashoffset = RING_CIRC; // boş halka
      if (choice === "break") {
        el.phaseBadge.textContent = "Focus done!";
        el.choiceA.textContent = "Short Break";
        el.choiceB.textContent = "Long Break";
      } else {
        el.phaseBadge.textContent = "Break over!";
        el.choiceA.textContent = "▶ Continue";
        el.choiceB.textContent = "Finish";
      }
    } else {
      // Normal geri sayım
      el.controls.classList.remove("hidden");
      el.choiceBox.classList.add("hidden");
      const phaseText =
        pomodoro.phase === "work"
          ? "Focus"
          : pomodoro.phase === "longBreak"
          ? "Long Break"
          : "Break";
      el.phaseBadge.textContent = phaseText;
      el.phaseEmoji.textContent = PHASE_EMOJI[pomodoro.phase] || "✎︎";
      el.btnPauseResume.textContent = pomodoro.awaitingStart
        ? "▶ Start"
        : pomodoro.paused
        ? "▶ Resume"
        : "⏸ Pause";
      updateTimerDisplay();
    }
  }

  // Günlük istatistik: bugünkü adet + odak süresi
  const hist = (currentState.stats && currentState.stats.history) || {};
  const today = hist[todayKey()] || { count: 0, focusMin: 0 };
  el.todayStat.textContent = `${today.count} done · ${fmtMin(today.focusMin)}`;

  // Haftalık grafik
  renderStats(hist);
}

// Son 7 günün grafiğini ve haftalık toplamları çiz
function renderStats(hist) {
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const now = new Date();
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    const rec = hist[key] || { count: 0, focusMin: 0 };
    days.push({ key, label: WD[d.getDay()], count: rec.count, focusMin: rec.focusMin });
  }
  const totalCount = days.reduce((a, b) => a + b.count, 0);
  const totalMin = days.reduce((a, b) => a + b.focusMin, 0);
  el.weekCount.textContent = totalCount;
  el.weekTime.textContent = fmtMin(totalMin);

  const max = Math.max(1, ...days.map((d) => d.count));
  const tKey = todayKey();
  el.weekChart.innerHTML = days
    .map((d) => {
      const h = d.count ? Math.max(6, Math.round((d.count / max) * 52)) : 3;
      const isToday = d.key === tKey ? " today" : "";
      return `<div class="bar-col${isToday}">
        <div class="bar-val">${d.count || ""}</div>
        <div class="bar" style="height:${h}px"></div>
        <div class="bar-lbl">${d.label}</div>
      </div>`;
    })
    .join("");
}

// Sadece geri sayım rakamını + saat halkasını güncelle (her saniye)
function updateTimerDisplay() {
  if (!currentState) return;
  const p = currentState.pomodoro;
  if (!p.running) return;
  const remaining = p.paused ? p.remainingMs : p.endTime - Date.now();
  el.timer.textContent = fmt(remaining);

  // Saat halkası: kalan süre oranında dolu
  const total = phaseTotalMs();
  const frac = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
  el.ringFg.style.strokeDasharray = RING_CIRC;
  el.ringFg.style.strokeDashoffset = (RING_CIRC * (1 - frac)).toFixed(2);
}

// Canlı geri sayım döngüsü
function startTick() {
  stopTick();
  tickInterval = setInterval(async () => {
    if (!currentState) return;
    const p = currentState.pomodoro;
    if (p.running && !p.paused) {
      // Süre bittiyse background faz değiştirmiş olabilir -> yeniden çek
      if (p.endTime - Date.now() <= 0) {
        await refresh();
      } else {
        updateTimerDisplay();
      }
    }
  }, 1000);
}
function stopTick() {
  if (tickInterval) clearInterval(tickInterval);
  tickInterval = null;
}

// Background'tan güncel state + ayarları çek
async function refresh() {
  const resp = await send("getState");
  if (!resp) return;
  currentState = resp.state;
  currentSettings = resp.settings;
  render();
}

// Ayar input'larını doldur
function fillSettingsInputs() {
  if (!currentSettings) return;
  el.workMin.value = currentSettings.workMin;
  el.breakMin.value = currentSettings.breakMin;
  el.longBreakMin.value = currentSettings.longBreakMin;
  el.longBreakEvery.value = currentSettings.longBreakEvery;
  el.standupMin.value = currentSettings.standupMin;
  el.waterMin.value = currentSettings.waterMin;
  el.soundEnabled.checked = currentSettings.soundEnabled;
  el.dndFullscreen.checked = currentSettings.dndFullscreen !== false;
  const vol = Math.round((currentSettings.volume ?? 0.5) * 100);
  el.volume.value = vol;
  el.volumeVal.textContent = vol + "%";
  el.blocklist.value = (currentSettings.blocklist || []).join("\n");
}

// ---------------------- Olay Bağlama ----------------------

// Mod toggle: aç -> pomodoro başlat, kapa -> sıfırla(normal)
el.modeToggle.addEventListener("change", async () => {
  if (el.modeToggle.checked) {
    await send("startPomodoro");
  } else {
    await send("resetPomodoro");
  }
  await refresh();
});

// Normal moddaki büyük başlat butonu
el.btnStartPomodoro.addEventListener("click", async () => {
  await send("startPomodoro");
  await refresh();
});

// Duraklat / Devam Et
el.btnPauseResume.addEventListener("click", async () => {
  if (!currentState) return;
  if (currentState.pomodoro.paused) {
    await send("resumePomodoro");
  } else {
    await send("pausePomodoro");
  }
  await refresh();
});

// Sıfırla
el.btnReset.addEventListener("click", async () => {
  await send("resetPomodoro");
  await refresh();
});

// Faz sonu seçimleri
el.choiceA.addEventListener("click", async () => {
  const c = currentState && currentState.pomodoro.awaitingChoice;
  if (c === "break") await send("chooseBreak", { kind: "short" });
  else if (c === "continue") await send("chooseContinue", { cont: true });
  await refresh();
});
el.choiceB.addEventListener("click", async () => {
  const c = currentState && currentState.pomodoro.awaitingChoice;
  if (c === "break") await send("chooseBreak", { kind: "long" });
  else if (c === "continue") await send("chooseContinue", { cont: false });
  await refresh();
});

// Ayarları kaydet
el.btnSaveSettings.addEventListener("click", async () => {
  const settings = {
    workMin: clampInt(el.workMin.value, 1, 120, 25),
    breakMin: clampInt(el.breakMin.value, 1, 60, 5),
    longBreakMin: clampInt(el.longBreakMin.value, 1, 90, 15),
    longBreakEvery: clampInt(el.longBreakEvery.value, 2, 12, 4),
    standupMin: clampInt(el.standupMin.value, 1, 240, 45),
    waterMin: clampInt(el.waterMin.value, 1, 240, 60),
    soundEnabled: el.soundEnabled.checked,
    dndFullscreen: el.dndFullscreen.checked,
    volume: clampInt(el.volume.value, 0, 100, 50) / 100,
    theme: (currentSettings && currentSettings.theme) || "system",
    // Her satırı/virgülü ayrı alan adı olarak al, temizle
    blocklist: el.blocklist.value
      .split(/[\n,]+/)
      .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
      .filter(Boolean),
  };
  await send("saveSettings", { settings });
  currentSettings = settings;
  fillSettingsInputs();
  render();
  // "Kaydedildi" mesajını kısa süre göster
  el.savedMsg.classList.add("show");
  setTimeout(() => el.savedMsg.classList.remove("show"), 1500);
});

// Tema butonu — döngüyle değiştir ve anında kaydet
el.themeBtn.addEventListener("click", async () => {
  const cur = (currentSettings && currentSettings.theme) || "system";
  const next = THEME_ORDER[(THEME_ORDER.indexOf(cur) + 1) % THEME_ORDER.length];
  applyTheme(next);
  if (currentSettings) {
    currentSettings.theme = next;
    await send("saveSettings", { settings: currentSettings });
  }
});

// Ses seviyesi kaydırıcısı — canlı etiket
el.volume.addEventListener("input", () => {
  el.volumeVal.textContent = el.volume.value + "%";
});

// Test butonları
el.btnTestStandup.addEventListener("click", () => send("testStandup"));
el.btnTestWater.addEventListener("click", () => send("testWater"));

// Sayı doğrulama yardımcısı
function clampInt(val, min, max, fallback) {
  let n = parseInt(val, 10);
  if (isNaN(n)) n = fallback;
  return Math.min(max, Math.max(min, n));
}

// ---------------------- Başlangıç ----------------------
(async function init() {
  await refresh();
  applyTheme((currentSettings && currentSettings.theme) || "system");
  fillSettingsInputs();
  startTick();
})();

// Popup kapanınca tick'i durdur
window.addEventListener("unload", stopTick);
