/**
 * FocusBuddy - content.js
 * -------------------------------------------------------------
 * Aktif sekmeye enjekte edilir. İşlevleri:
 *  1) background'dan gelen mesajla ekran ortasında karakter animasyonu gösterir
 *     (birden çok karakter varyantından rastgele seçer, kuyruk mantığı korunur).
 *  2) "Rahatsız etme": sayfa tam ekran/sunum modundayken karakteri bastırır.
 *  3) Odak modu: pomodoro çalışma fazındayken engel listesindeki siteleri
 *     tam ekran bir uyarı katmanıyla kapatır.
 */

(() => {
  if (window.__focusBuddyInjected) return;
  window.__focusBuddyInjected = true;

  const AUTO_HIDE_MS = 5500; // ~5-6 sn ekranda kalsın
  const FADE_MS = 450; // fade-out (content.css ile uyumlu)

  const queue = [];
  let showing = false;
  let currentEl = null;
  let autoHideTimer = null;

  // Ayarlar (storage'dan) ve odak durumu (background'dan)
  let settings = { blocklist: [], dndFullscreen: true };
  let blockingActive = false; // çalışma fazı aktif mi
  let blockDismissed = false; // kullanıcı bu fazda engeli gizledi mi

  // ---------------------- SVG Karakterler ----------------------

  // Siyah-beyaz çizgi film paleti
  const INK = "#131313";
  const FILL = "#ffffff";
  const GRAY = "#cfcfcf";

  // Ayağa kalk #1: dans eden Cin Ali (B&W çubuk adam) — kollar havada, bir bacak tekmede
  function cinAliDance1() {
    return `
      <svg viewBox="0 0 120 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <!-- baş -->
        <circle cx="58" cy="24" r="13" fill="${FILL}" stroke="${INK}" stroke-width="3"/>
        <circle cx="53" cy="22" r="2.3" fill="${INK}"/>
        <circle cx="63" cy="22" r="2.3" fill="${INK}"/>
        <path d="M52 29 q6 6 12 0" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>
        <!-- gövde -->
        <line x1="58" y1="37" x2="60" y2="82" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
        <!-- kollar (dans: biri yukarı biri yana) -->
        <g class="fb-arms">
          <line x1="59" y1="50" x2="36" y2="34" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
          <line x1="59" y1="50" x2="84" y2="44" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
        </g>
        <!-- bacaklar (biri tekmede) -->
        <line x1="60" y1="82" x2="44" y2="116" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
        <line x1="60" y1="82" x2="82" y2="104" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      </svg>`;
  }

  // Ayağa kalk #2: dans eden Cin Ali (farklı poz) — diğer bacak tekmede
  function cinAliDance2() {
    return `
      <svg viewBox="0 0 120 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="62" cy="24" r="13" fill="${FILL}" stroke="${INK}" stroke-width="3"/>
        <circle cx="57" cy="22" r="2.3" fill="${INK}"/>
        <circle cx="67" cy="22" r="2.3" fill="${INK}"/>
        <path d="M56 29 q6 6 12 0" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>
        <line x1="62" y1="37" x2="60" y2="82" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
        <g class="fb-arms">
          <line x1="61" y1="50" x2="84" y2="34" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
          <line x1="61" y1="50" x2="36" y2="44" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
        </g>
        <line x1="60" y1="82" x2="78" y2="116" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
        <line x1="60" y1="82" x2="38" y2="104" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      </svg>`;
  }

  // Su #1: gülen su damlası (B&W)
  function waterDrop() {
    return `
      <svg viewBox="0 0 120 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M60 18 C60 18 96 66 96 92 a36 36 0 0 1 -72 0 C24 66 60 18 60 18 Z" fill="${FILL}" stroke="${INK}" stroke-width="3"/>
        <path d="M40 80 a20 20 0 0 0 10 20" stroke="${GRAY}" stroke-width="4" fill="none" stroke-linecap="round"/>
        <circle cx="52" cy="92" r="3" fill="${INK}"/>
        <circle cx="70" cy="92" r="3" fill="${INK}"/>
        <path d="M52 102 q9 8 18 0" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>
      </svg>`;
  }

  // Su #2: su bardağı (B&W)
  function waterGlass() {
    return `
      <svg viewBox="0 0 120 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M36 40 L84 40 L78 120 L42 120 Z" fill="${FILL}" stroke="${INK}" stroke-width="3"/>
        <path d="M40 66 L80 66 L77 116 L43 116 Z" fill="${GRAY}"/>
        <circle cx="53" cy="90" r="2.6" fill="${INK}"/>
        <circle cx="67" cy="90" r="2.6" fill="${INK}"/>
        <path d="M53 98 q7 6 14 0" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/>
        <circle cx="50" cy="76" r="3" fill="none" stroke="${INK}" stroke-width="2"/>
        <circle cx="70" cy="82" r="2.4" fill="none" stroke="${INK}" stroke-width="2"/>
      </svg>`;
  }

  const CHARACTERS = {
    standup: {
      svgs: [cinAliDance1, cinAliDance2],
      label: "Dance break — stand up & move!",
      cssClass: "fb-anim-standup",
    },
    water: {
      svgs: [waterDrop, waterGlass],
      label: "Stay hydrated!",
      cssClass: "fb-anim-water",
    },
  };

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const isFullscreen = () =>
    !!(document.fullscreenElement || document.webkitFullscreenElement);

  // ---------------------- Karakter Gösterimi -------------------

  function showNext() {
    if (showing || !queue.length) return;
    // Rahatsız etme: tam ekranda beklet, çıkınca göster
    if (settings.dndFullscreen && isFullscreen()) return;

    const type = queue.shift();
    const cfg = CHARACTERS[type];
    if (!cfg) return;

    showing = true;

    const overlay = document.createElement("div");
    overlay.className = "fb-overlay";
    overlay.innerHTML = `
      <div class="fb-card ${cfg.cssClass}">
        <button class="fb-close" title="Kapat" aria-label="Kapat">×</button>
        <div class="fb-char">${pick(cfg.svgs)()}</div>
        <div class="fb-label">${cfg.label}</div>
      </div>`;

    document.documentElement.appendChild(overlay);
    currentEl = overlay;
    overlay.querySelector(".fb-close").addEventListener("click", () => hide());

    // Karaktere tıklayınca zıplama tepkisi 🤾
    const charEl = overlay.querySelector(".fb-char");
    charEl.addEventListener("click", () => {
      charEl.classList.remove("fb-boing");
      void charEl.offsetWidth; // reflow -> animasyonu yeniden başlat
      charEl.classList.add("fb-boing");
    });

    autoHideTimer = setTimeout(() => hide(), AUTO_HIDE_MS);
  }

  function hide() {
    if (!currentEl) return;
    clearTimeout(autoHideTimer);
    const el = currentEl;
    const card = el.querySelector(".fb-card");
    if (card) card.classList.add("fb-fadeout");
    setTimeout(() => {
      el.remove();
      currentEl = null;
      showing = false;
      showNext();
    }, FADE_MS);
  }

  function enqueue(type) {
    if (!CHARACTERS[type]) return;
    queue.push(type);
    showNext();
  }

  // Tam ekrandan çıkınca bekleyen karakteri göster
  document.addEventListener("fullscreenchange", () => {
    if (!isFullscreen()) showNext();
  });

  // ---------------------- Konfeti 🎉 ---------------------------
  // Siyah-beyaz konfeti (gri tonlar — çoğu sayfada görünür)
  const CONFETTI_COLORS = ["#131313", "#131313", "#000000", "#3a3a3a", "#5a5a5a", "#131313", "#777777"];

  function launchConfetti() {
    // Rahatsız etme: tam ekranda kutlama gösterme
    if (settings.dndFullscreen && isFullscreen()) return;

    const box = document.createElement("div");
    box.className = "fb-confetti";
    const COUNT = 70;
    for (let i = 0; i < COUNT; i++) {
      const piece = document.createElement("div");
      piece.className = "fb-confetti-piece";
      const color = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
      const left = Math.random() * 100;
      const delay = Math.random() * 0.5;
      const dur = 2.4 + Math.random() * 1.6;
      const size = 7 + Math.random() * 7;
      const rot = Math.random() * 360;
      piece.style.left = left + "vw";
      piece.style.background = color;
      piece.style.width = size + "px";
      piece.style.height = size * (0.5 + Math.random()) + "px";
      piece.style.animationDelay = delay + "s";
      piece.style.animationDuration = dur + "s";
      piece.style.transform = `rotate(${rot}deg)`;
      // yarısı yuvarlak, yarısı köşeli
      if (Math.random() > 0.5) piece.style.borderRadius = "50%";
      box.appendChild(piece);
    }
    document.documentElement.appendChild(box);
    setTimeout(() => box.remove(), 4200);
  }

  // ---------------------- Odak Engelleme ----------------------

  function hostMatches(host, domain) {
    domain = String(domain || "").replace(/^www\./, "").toLowerCase().trim();
    if (!domain) return false;
    host = host.replace(/^www\./, "").toLowerCase();
    return host === domain || host.endsWith("." + domain);
  }

  let blockEl = null;

  function showBlockOverlay() {
    if (blockEl) return;
    blockEl = document.createElement("div");
    blockEl.className = "fb-block";
    blockEl.innerHTML = `
      <div class="fb-block-card">
        <div class="fb-block-emoji">✋︎</div>
        <h2>Focus Mode ON</h2>
        <p>This site is blocked during your focus session.<br/>Time to lock in!</p>
        <button class="fb-block-hide">Hide on this tab</button>
      </div>`;
    document.documentElement.appendChild(blockEl);
    blockEl.querySelector(".fb-block-hide").addEventListener("click", () => {
      blockDismissed = true;
      removeBlockOverlay();
    });
  }

  function removeBlockOverlay() {
    if (blockEl) {
      blockEl.remove();
      blockEl = null;
    }
  }

  function evaluateBlock() {
    const host = location.hostname.replace(/^www\./, "");
    const match =
      blockingActive &&
      !blockDismissed &&
      settings.blocklist.some((d) => hostMatches(host, d));
    if (match) showBlockOverlay();
    else removeBlockOverlay();
  }

  // ---------------------- Ayar Yükleme ------------------------

  function loadSettings() {
    try {
      chrome.storage.sync.get("settings", (r) => {
        const s = (r && r.settings) || {};
        settings.blocklist = Array.isArray(s.blocklist) ? s.blocklist : [];
        settings.dndFullscreen = s.dndFullscreen !== false; // varsayılan true
        evaluateBlock();
      });
    } catch (e) {
      /* yoksay */
    }
  }

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "sync" && ch.settings) loadSettings();
  });

  // ---------------------- Mesaj Dinleyici ---------------------

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return false;
    if (msg.action === "showCharacter") {
      enqueue(msg.character);
      sendResponse && sendResponse({ ok: true });
    } else if (msg.action === "confetti") {
      launchConfetti();
      sendResponse && sendResponse({ ok: true });
    } else if (msg.action === "focusState") {
      blockingActive = !!msg.blocking;
      // Yeni çalışma fazı başladığında "gizle" tercihi sıfırlanır
      if (!blockingActive) blockDismissed = false;
      evaluateBlock();
    }
    return false;
  });

  // ---------------------- Başlangıç ---------------------------
  loadSettings();
  try {
    chrome.runtime.sendMessage({ action: "getFocusState" }, (resp) => {
      void chrome.runtime.lastError;
      if (resp) {
        blockingActive = !!resp.blocking;
        evaluateBlock();
      }
    });
  } catch (e) {
    /* yoksay */
  }
})();
