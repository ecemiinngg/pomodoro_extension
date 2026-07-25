/**
 * FocusBuddy - offscreen.js
 * -------------------------------------------------------------
 * MV3 service worker'ı ses çalamaz. Bu görünmez offscreen belgesi
 * Web Audio API ile kısa ton dizileri üretir (harici ses dosyası yok).
 *
 * background.js -> { target:"offscreen", action:"playSound", sound } mesajı gönderir.
 */

let audioCtx = null;

function getCtx() {
  if (!audioCtx) {
    audioCtx = new (self.AudioContext || self.webkitAudioContext)();
  }
  return audioCtx;
}

/**
 * Tek bir "nota" çal.
 * @param {number} freq   frekans (Hz)
 * @param {number} start  başlangıç gecikmesi (sn)
 * @param {number} dur    süre (sn)
 * @param {number} vol    ses (0-1)
 * @param {string} type   dalga tipi
 */
function playNote(ctx, freq, start, dur, vol = 0.2, type = "sine") {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  osc.connect(gain);
  gain.connect(ctx.destination);

  const t0 = ctx.currentTime + start;
  // Yumuşak giriş/çıkış (tık sesini önler)
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// Her hatırlatma tipi için farklı melodi. v = ses seviyesi çarpanı (0-1)
const SOUNDS = {
  // Çalışma başlangıcı: yükselen iki nota (motive edici)
  work: (ctx, v) => {
    playNote(ctx, 523, 0.0, 0.14, 0.22 * v, "triangle"); // C5
    playNote(ctx, 784, 0.14, 0.22, 0.22 * v, "triangle"); // G5
  },
  // Mola: yumuşak inen üçlü çan
  break: (ctx, v) => {
    playNote(ctx, 784, 0.0, 0.18, 0.2 * v, "sine"); // G5
    playNote(ctx, 659, 0.16, 0.18, 0.2 * v, "sine"); // E5
    playNote(ctx, 523, 0.32, 0.3, 0.2 * v, "sine"); // C5
  },
  // Uzun mola: daha uzun, ferah dizi
  longBreak: (ctx, v) => {
    playNote(ctx, 659, 0.0, 0.2, 0.2 * v, "sine");
    playNote(ctx, 784, 0.18, 0.2, 0.2 * v, "sine");
    playNote(ctx, 1047, 0.36, 0.45, 0.22 * v, "sine"); // C6
  },
  // Ayağa kalk: kısa çift uyarı
  standup: (ctx, v) => {
    playNote(ctx, 440, 0.0, 0.16, 0.22 * v, "square");
    playNote(ctx, 587, 0.18, 0.2, 0.2 * v, "square");
  },
  // Su iç: yumuşak "damla" blip
  water: (ctx, v) => {
    playNote(ctx, 988, 0.0, 0.1, 0.18 * v, "sine");
    playNote(ctx, 1319, 0.08, 0.16, 0.16 * v, "sine");
  },
};

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.target !== "offscreen") return;
  if (msg.action === "playSound") {
    const ctx = getCtx();
    // Kullanıcı etkileşimi olmadan çalması için context'i devam ettir
    if (ctx.state === "suspended") ctx.resume();
    const v = typeof msg.volume === "number" ? Math.max(0, Math.min(1, msg.volume)) : 0.5;
    if (v <= 0) return; // sessiz
    const fn = SOUNDS[msg.sound] || SOUNDS.water;
    try {
      fn(ctx, v);
    } catch (e) {
      /* yoksay */
    }
  }
});
