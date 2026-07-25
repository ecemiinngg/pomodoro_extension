/**
 * FocusBuddy - background.js (Service Worker / Manifest V3)
 * -------------------------------------------------------------
 * Tüm zamanlayıcı mantığı burada tutulur. Service worker uykuya
 * dalabildiği için setInterval/setTimeout YERİNE chrome.alarms kullanılır.
 *
 * Alarmlar:
 *  - "fb_pomodoro" : pomodoro faz geçişleri (çalışma -> mola -> çalışma...)
 *  - "fb_standup"  : sadece NORMAL modda, her N dk "ayağa kalk" hatırlatması
 *  - "fb_water"    : her modda, her M dk "su iç" hatırlatması (bağımsız)
 *
 * Özellikler: uzun mola (N pomodoroda bir), otomatik döngü (aç/kapa),
 * ses efekti (offscreen + Web Audio), günlük tamamlanan pomodoro istatistiği.
 *
 * State chrome.storage.local, ayarlar chrome.storage.sync içinde tutulur.
 */

// ------------------------- Sabitler ---------------------------
const ALARM_POMODORO = "fb_pomodoro";
const ALARM_STANDUP = "fb_standup";
const ALARM_WATER = "fb_water";

const NOTIF_ICON = "assets/icon128.png";

// Varsayılan ayarlar
const DEFAULT_SETTINGS = {
  workMin: 25, // pomodoro çalışma süresi
  breakMin: 5, // kısa mola süresi
  longBreakMin: 15, // uzun mola süresi
  longBreakEvery: 4, // kaç pomodoroda bir uzun mola
  standupMin: 45, // "ayağa kalk" sıklığı (normal mod)
  waterMin: 60, // "su iç" sıklığı (her mod)
  soundEnabled: true, // ses efekti
  volume: 0.5, // ses seviyesi (0-1)
  blocklist: [], // odak modunda engellenecek alan adları (["twitter.com", ...])
  dndFullscreen: true, // tam ekran/sunumda karakteri bastır (rahatsız etme)
  theme: "system", // "system" | "light" | "dark" (popup teması)
};

// Varsayılan zamanlayıcı state'i
const DEFAULT_STATE = {
  mode: "normal", // "normal" | "pomodoro"
  pomodoro: {
    running: false,
    paused: false,
    phase: "work", // "work" | "break" | "longBreak"
    endTime: 0, // faz bitiş zamanı (ms, epoch)
    remainingMs: 0, // duraklatıldığında/beklerken kalan süre
    cycleCount: 0, // tamamlanan çalışma fazı sayısı (bu oturum)
    awaitingStart: false, // otomatik döngü kapalıyken sonraki fazı bekliyor mu
    awaitingChoice: null, // null | "break" (kısa/uzun seç) | "continue" (devam et?)
  },
  stats: {
    // Gün bazında geçmiş: { "YYYY-M-D": { count, focusMin } }
    history: {},
  },
};

// ------------------------- Yardımcılar ------------------------

async function getSettings() {
  const stored = await chrome.storage.sync.get("settings");
  return { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
}

async function getState() {
  const stored = await chrome.storage.local.get("state");
  const base = structuredClone(DEFAULT_STATE);
  if (stored.state) {
    base.mode = stored.state.mode ?? base.mode;
    base.pomodoro = { ...base.pomodoro, ...(stored.state.pomodoro || {}) };
    base.stats = { ...base.stats, ...(stored.state.stats || {}) };
  }
  return base;
}

async function setState(state) {
  await chrome.storage.local.set({ state });
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// 60 günden eski istatistik kayıtlarını temizle (sınırsız büyümesin)
function pruneHistory(history) {
  const now = new Date();
  const cutoff = now.getTime() - 60 * 24 * 60 * 60 * 1000;
  for (const key of Object.keys(history)) {
    const [y, m, d] = key.split("-").map(Number);
    const t = new Date(y, (m || 1) - 1, d || 1).getTime();
    if (t < cutoff) delete history[key];
  }
}

// Sistem bildirimi. id, tür önekidir ("standup" | "water" | "chooseBreak" | "chooseContinue").
// buttons: [{title}] -> bildirime tıklanabilir aksiyon butonu ekler.
function sendNotification(type, title, message, buttons) {
  const opts = {
    type: "basic",
    iconUrl: NOTIF_ICON,
    title,
    message,
    priority: 2,
  };
  if (buttons && buttons.length) opts.buttons = buttons;
  // id: "tür::zaman" -> onButtonClicked içinde tür ayrıştırılır
  chrome.notifications.create(type + "::" + Date.now(), opts);
}

// ----------------------- Ses (Offscreen) ----------------------
let creatingOffscreen = null;

// Offscreen belgesinin var olduğundan emin ol (ses çalmak için)
async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
  });
  if (contexts.length > 0) return;
  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }
  creatingOffscreen = chrome.offscreen.createDocument({
    url: "offscreen/offscreen.html",
    reasons: ["AUDIO_PLAYBACK"],
    justification: "Zamanlayıcı ses efektlerini çalmak için.",
  });
  try {
    await creatingOffscreen;
  } catch (e) {
    // yarış durumu: belge zaten oluşturulmuş olabilir
  } finally {
    creatingOffscreen = null;
  }
}

// Ses çal (ayar kapalıysa sessiz geç)
async function playSound(sound) {
  const s = await getSettings();
  if (!s.soundEnabled) return;
  try {
    await ensureOffscreen();
    chrome.runtime.sendMessage(
      { target: "offscreen", action: "playSound", sound, volume: s.volume },
      () => void chrome.runtime.lastError
    );
  } catch (e) {
    /* yoksay */
  }
}

// Odak modu (çalışma fazı aktif) durumunu tüm sekmelere yayınla
async function broadcastFocus() {
  const state = await getState();
  const blocking =
    state.mode === "pomodoro" &&
    state.pomodoro.running &&
    state.pomodoro.phase === "work" &&
    !state.pomodoro.paused;
  try {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      if (!t.id || !t.url || /^(chrome|edge|about|chrome-extension):/i.test(t.url)) continue;
      chrome.tabs.sendMessage(t.id, { action: "focusState", blocking }, () => {
        void chrome.runtime.lastError;
      });
    }
  } catch (e) {
    /* yoksay */
  }
}

/**
 * Aktif sekmeye karakter animasyonu tetikleme mesajı gönder.
 * type: "standup" | "water"
 */
async function triggerCharacter(type) {
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tabs || !tabs.length) return;
    const tab = tabs[0];
    if (!tab.id) return;
    if (!tab.url || /^(chrome|edge|about|chrome-extension):/i.test(tab.url)) return;
    chrome.tabs.sendMessage(tab.id, { action: "showCharacter", character: type }, () => {
      void chrome.runtime.lastError;
    });
  } catch (e) {
    /* yoksay */
  }
}

// Aktif sekmede konfeti patlat (pomodoro tamamlanınca kutlama)
async function triggerConfetti() {
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tabs || !tabs.length) return;
    const tab = tabs[0];
    if (!tab.id || !tab.url || /^(chrome|edge|about|chrome-extension):/i.test(tab.url)) return;
    chrome.tabs.sendMessage(tab.id, { action: "confetti" }, () => {
      void chrome.runtime.lastError;
    });
  } catch (e) {
    /* yoksay */
  }
}

// "Ayağa kalk" — bildirim (ertele butonlu) + karakter
function fireStandup() {
  sendNotification(
    "standup",
    "Stand Up & Stretch!",
    "Get up, shake it off, and get that blood flowing!",
    [{ title: "Snooze 5 min" }]
  );
  triggerCharacter("standup");
}

// "Su iç" — bildirim (ertele butonlu) + karakter
function fireWater() {
  sendNotification("water", "Hydration Time!", "Take a sip — future you says thanks!", [
    { title: "Snooze 5 min" },
  ]);
  triggerCharacter("water");
}

// ------------------------- Alarm Kurulumu ---------------------

async function setupWaterAlarm() {
  const s = await getSettings();
  await chrome.alarms.clear(ALARM_WATER);
  chrome.alarms.create(ALARM_WATER, {
    periodInMinutes: s.waterMin,
    delayInMinutes: s.waterMin,
  });
}

async function setupStandupAlarm() {
  const state = await getState();
  await chrome.alarms.clear(ALARM_STANDUP);
  // Pomodoro aktifse standup devre dışı — mola mantığı bu görevi üstlenir
  if (state.mode === "pomodoro" && state.pomodoro.running) return;
  const s = await getSettings();
  chrome.alarms.create(ALARM_STANDUP, {
    periodInMinutes: s.standupMin,
    delayInMinutes: s.standupMin,
  });
}

async function refreshReminderAlarms() {
  await setupWaterAlarm();
  await setupStandupAlarm();
}

// ------------------------- Pomodoro Mantığı -------------------

// Bir fazı başlat/hazırla. auto=false ise başlatmadan bekletir (otomatik döngü kapalı)
async function beginPhase(state, phase, durationMin, auto) {
  const now = Date.now();
  state.pomodoro.phase = phase;
  if (auto) {
    state.pomodoro.paused = false;
    state.pomodoro.awaitingStart = false;
    state.pomodoro.remainingMs = 0;
    state.pomodoro.endTime = now + durationMin * 60 * 1000;
    await chrome.alarms.clear(ALARM_POMODORO);
    chrome.alarms.create(ALARM_POMODORO, { when: state.pomodoro.endTime });
  } else {
    // Kullanıcı "Başlat/Devam"a basana kadar bekle
    state.pomodoro.paused = true;
    state.pomodoro.awaitingStart = true;
    state.pomodoro.remainingMs = durationMin * 60 * 1000;
    state.pomodoro.endTime = 0;
    await chrome.alarms.clear(ALARM_POMODORO);
  }
}

// Pomodoro'yu başlat (çalışma fazıyla)
async function startPomodoro() {
  const s = await getSettings();
  const state = await getState();
  state.mode = "pomodoro";
  state.pomodoro.running = true;
  state.pomodoro.cycleCount = 0;
  state.pomodoro.awaitingChoice = null;
  await beginPhase(state, "work", s.workMin, true);
  await setState(state);
  // Pomodoro aktifken standup kapalı, su devam eder
  await setupStandupAlarm();
  await setupWaterAlarm();
  await broadcastFocus();
}

// Faz geçişi (alarm tetiklendiğinde)
async function handlePomodoroTransition() {
  const s = await getSettings();
  const state = await getState();
  if (!state.pomodoro.running || state.pomodoro.paused) return;

  if (state.pomodoro.phase === "work") {
    // Çalışma bitti -> sayaç + çalışılan süreyi kaydet (geçmişe işle)
    state.pomodoro.cycleCount += 1;
    if (!state.stats) state.stats = { history: {} };
    if (!state.stats.history) state.stats.history = {};
    const key = todayStr();
    if (!state.stats.history[key]) state.stats.history[key] = { count: 0, focusMin: 0 };
    state.stats.history[key].count += 1;
    state.stats.history[key].focusMin += s.workMin; // tamamlanan seansın odak dakikası
    pruneHistory(state.stats.history);

    // Otomatik geçme YOK -> kullanıcıya "kısa mı uzun mu mola?" sor
    state.pomodoro.awaitingChoice = "break";
    state.pomodoro.paused = true;
    state.pomodoro.endTime = 0;
    await chrome.alarms.clear(ALARM_POMODORO);

    // KRİTİK: istatistik + durum yan etkilerden ÖNCE kaydedilir
    await setState(state);

    triggerConfetti();
    playSound("break");
    sendNotification(
      "chooseBreak",
      "Focus done! 🎉",
      `${state.pomodoro.cycleCount} session${state.pomodoro.cycleCount === 1 ? "" : "s"} done. Pick your break:`,
      [{ title: "Short break" }, { title: "Long break" }]
    );
  } else {
    // Mola bitti -> "devam edelim mi?" sor
    state.pomodoro.awaitingChoice = "continue";
    state.pomodoro.paused = true;
    state.pomodoro.endTime = 0;
    await chrome.alarms.clear(ALARM_POMODORO);
    await setState(state);

    playSound("work");
    sendNotification(
      "chooseContinue",
      "Break over!",
      "Ready for another focus session?",
      [{ title: "Continue" }, { title: "Finish" }]
    );
  }

  await broadcastFocus();
}

// Kullanıcı mola türünü seçti (kısa/uzun) -> molayı başlat
async function chooseBreak(kind) {
  const s = await getSettings();
  const state = await getState();
  if (!state.pomodoro.running || state.pomodoro.awaitingChoice !== "break") return;
  const isLong = kind === "long";
  state.pomodoro.awaitingChoice = null;
  await beginPhase(state, isLong ? "longBreak" : "break", isLong ? s.longBreakMin : s.breakMin, true);
  await setState(state);
  // Mola başladı -> "ayağa kalk" + ses + karakter
  fireStandup();
  playSound(isLong ? "longBreak" : "break");
  await broadcastFocus();
}

// Kullanıcı devam kararını verdi -> yeni çalışma fazı veya bitir
async function chooseContinue(cont) {
  const s = await getSettings();
  const state = await getState();
  if (!state.pomodoro.running || state.pomodoro.awaitingChoice !== "continue") return;
  if (cont) {
    state.pomodoro.awaitingChoice = null;
    await beginPhase(state, "work", s.workMin, true);
    await setState(state);
    playSound("work");
    await broadcastFocus();
  } else {
    // Bitir -> normal moda dön (istatistik korunur)
    await resetPomodoro();
  }
}

// Hatırlatmayı ertele: N dk sonra tekrar tetikle
function snooze(type, minutes = 5) {
  chrome.alarms.create("fb_snooze_" + type, { delayInMinutes: minutes });
}

async function pausePomodoro() {
  const state = await getState();
  if (!state.pomodoro.running || state.pomodoro.paused) return;
  if (state.pomodoro.awaitingChoice) return; // seçim beklerken duraklatma yok
  state.pomodoro.remainingMs = Math.max(0, state.pomodoro.endTime - Date.now());
  state.pomodoro.paused = true;
  state.pomodoro.awaitingStart = false;
  await setState(state);
  await chrome.alarms.clear(ALARM_POMODORO);
  await broadcastFocus();
}

async function resumePomodoro() {
  const state = await getState();
  if (!state.pomodoro.running || !state.pomodoro.paused) return;
  if (state.pomodoro.awaitingChoice) return; // seçim beklerken devam yok

  state.pomodoro.endTime = Date.now() + state.pomodoro.remainingMs;
  state.pomodoro.paused = false;
  state.pomodoro.awaitingStart = false;
  state.pomodoro.remainingMs = 0;
  await setState(state);
  await chrome.alarms.clear(ALARM_POMODORO);
  chrome.alarms.create(ALARM_POMODORO, { when: state.pomodoro.endTime });
  await broadcastFocus();
}

async function resetPomodoro() {
  const state = await getState();
  const stats = state.stats; // günlük istatistik korunur
  state.mode = "normal";
  state.pomodoro = structuredClone(DEFAULT_STATE.pomodoro);
  state.stats = stats;
  await setState(state);
  await chrome.alarms.clear(ALARM_POMODORO);
  await refreshReminderAlarms();
  await broadcastFocus();
}

// Enjekte edilemeyen sayfa mı? (chrome://, web store, PDF görüntüleyici vb.)
function isRestrictedUrl(url) {
  return (
    !url ||
    /^(chrome|edge|about|chrome-extension|devtools|view-source):/i.test(url) ||
    url.startsWith("https://chrome.google.com/webstore") ||
    url.startsWith("https://chromewebstore.google.com")
  );
}

/**
 * Content script'i şu anda AÇIK olan tüm sekmelere enjekte et.
 * (Manifest content_scripts yalnızca kurulumdan sonra yüklenen sayfalara
 * girer; bu fonksiyon zaten açık sekmeleri de kapsar.)
 */
async function injectIntoOpenTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || isRestrictedUrl(tab.url)) continue;
      try {
        await chrome.scripting.insertCSS({
          target: { tabId: tab.id, allFrames: false },
          files: ["content/content.css"],
        });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: false },
          files: ["content/content.js"],
        });
      } catch (e) {
        // bazı sekmeler (kısıtlı/askıya alınmış) enjeksiyona izin vermez -> atla
      }
    }
  } catch (e) {
    /* yoksay */
  }
}

// ------------------------- Olay Dinleyiciler ------------------

chrome.runtime.onInstalled.addListener(async () => {
  const s = await chrome.storage.sync.get("settings");
  if (!s.settings) {
    await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS });
  }
  const st = await chrome.storage.local.get("state");
  if (!st.state) {
    await setState(structuredClone(DEFAULT_STATE));
  }
  await refreshReminderAlarms();
  // Kurulum/güncelleme anında zaten açık olan tüm sekmelere enjekte et
  await injectIntoOpenTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  const state = await getState();
  if (state.mode === "pomodoro" && state.pomodoro.running && !state.pomodoro.paused) {
    if (state.pomodoro.endTime <= Date.now()) {
      await handlePomodoroTransition();
    } else {
      await chrome.alarms.clear(ALARM_POMODORO);
      chrome.alarms.create(ALARM_POMODORO, { when: state.pomodoro.endTime });
    }
  }
  await setupWaterAlarm();
  await setupStandupAlarm();
  await injectIntoOpenTabs();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  switch (alarm.name) {
    case ALARM_POMODORO:
      await handlePomodoroTransition();
      break;
    case ALARM_STANDUP:
      fireStandup();
      playSound("standup");
      break;
    case ALARM_WATER:
      fireWater();
      playSound("water");
      break;
    // Ertelenen hatırlatmalar (tek seferlik)
    case "fb_snooze_standup":
      fireStandup();
      playSound("standup");
      break;
    case "fb_snooze_water":
      fireWater();
      playSound("water");
      break;
  }
});

// Klavye kısayolları
chrome.commands.onCommand.addListener(async (command) => {
  const state = await getState();
  if (command === "toggle-start-pause") {
    if (!state.pomodoro.running) await startPomodoro();
    else if (state.pomodoro.paused) await resumePomodoro();
    else await pausePomodoro();
  } else if (command === "reset-pomodoro") {
    await resetPomodoro();
  }
});

// Bildirim aksiyon butonları
chrome.notifications.onButtonClicked.addListener(async (notifId, btnIndex) => {
  const type = notifId.split("::")[0];
  chrome.notifications.clear(notifId);
  if (type === "standup") snooze("standup");
  else if (type === "water") snooze("water");
  // Mola seçimi: 0 = kısa, 1 = uzun
  else if (type === "chooseBreak") await chooseBreak(btnIndex === 1 ? "long" : "short");
  // Devam kararı: 0 = devam, 1 = bitir
  else if (type === "chooseContinue") await chooseContinue(btnIndex === 0);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Offscreen'e yönelik mesajları burada işleme
  if (msg && msg.target === "offscreen") return false;

  (async () => {
    switch (msg.action) {
      case "getState": {
        const state = await getState();
        const settings = await getSettings();
        sendResponse({ state, settings });
        break;
      }
      case "getFocusState": {
        // content.js açılışta odak modu aktif mi diye sorar
        const state = await getState();
        const blocking =
          state.mode === "pomodoro" &&
          state.pomodoro.running &&
          state.pomodoro.phase === "work" &&
          !state.pomodoro.paused;
        sendResponse({ blocking });
        break;
      }
      case "startPomodoro":
        await startPomodoro();
        sendResponse({ ok: true });
        break;
      case "pausePomodoro":
        await pausePomodoro();
        sendResponse({ ok: true });
        break;
      case "resumePomodoro":
        await resumePomodoro();
        sendResponse({ ok: true });
        break;
      case "resetPomodoro":
        await resetPomodoro();
        sendResponse({ ok: true });
        break;
      case "chooseBreak":
        await chooseBreak(msg.kind);
        sendResponse({ ok: true });
        break;
      case "chooseContinue":
        await chooseContinue(!!msg.cont);
        sendResponse({ ok: true });
        break;
      case "saveSettings": {
        await chrome.storage.sync.set({ settings: msg.settings });
        await refreshReminderAlarms();
        sendResponse({ ok: true });
        break;
      }
      case "testStandup":
        fireStandup();
        playSound("standup");
        sendResponse({ ok: true });
        break;
      case "testWater":
        fireWater();
        playSound("water");
        sendResponse({ ok: true });
        break;
      default:
        sendResponse({ ok: false, error: "unknown action" });
    }
  })();
  return true; // async yanıt
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.settings) {
    refreshReminderAlarms();
  }
});
