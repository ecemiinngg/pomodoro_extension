# 🎯 FocusBuddy

Odaklanmana yardım eden bir Chrome Extension (Manifest V3).
**Pomodoro** zamanlayıcısı, **"ayağa kalk"** ve **"su iç"** hatırlatmaları — ekran
ortasında sevimli karakter animasyonları + sistem bildirimleriyle.

## ✨ Özellikler

- **Pomodoro Modu**: 25 dk çalışma / 5 dk mola (ayarlanabilir), canlı geri sayım,
  Duraklat / Devam Et / Sıfırla, tamamlanan pomodoro sayacı.
- **Uzun mola**: her N pomodoroda bir (varsayılan 4) daha uzun mola (varsayılan 15 dk).
- **Otomatik döngü**: mola/çalışma fazları kendiliğinden başlar (kapatılabilir — kapalıysa
  her faz sonunda "Başlat" ile devam edersin).
- **Ses efekti**: her faz geçişi ve hatırlatmada Web Audio ile üretilen kısa ton
  (MV3 offscreen document; harici ses dosyası yok). Ayarlardan kapatılabilir.
- **Günlük istatistik**: bugün tamamlanan pomodoro sayısı.
- **Bildirim butonları**: hatırlatma bildiriminde "5 dk ertele", mola bildiriminde "Molayı atla".
- **Klavye kısayolları**: başlat/duraklat ve sıfırla (chrome://extensions/shortcuts'tan değiştirilebilir).
- **Odak modu (site engelleme)**: çalışma fazında, listelenen siteler tam ekran uyarıyla kapatılır.
- **Karakter çeşitliliği**: her hatırlatmada rastgele farklı karakter (2 ayağa-kalk + 2 su varyantı).
- **Ses seviyesi** kaydırıcısı ve **karanlık tema** (sistem temasına göre).
- **Rahatsız etme**: sayfa tam ekran/sunum modundayken karakter bastırılır.
- **Normal Mod** (Pomodoro kapalıyken): her 45 dk'da bir "ayağa kalk" hatırlatması.
- **Su içme hatırlatması**: her modda, her 60 dk'da bir — diğer zamanlayıcılardan bağımsız.
- **Karakter animasyonları**: "sosisli sandviç adam" (ayağa kalk) ve "su damlası" (su iç),
  inline SVG + CSS keyframe. Aynı anda tetiklenirlerse kuyruğa alınır.
- Tüm state ve ayarlar kalıcı: popup kapansa/tarayıcı yeniden başlasa da zamanlayıcılar korunur.

## 📁 Dosya Yapısı

```
FocusBuddy/
├── manifest.json            # Manifest V3 tanımı
├── background/
│   └── background.js        # Service worker — chrome.alarms zamanlayıcı mantığı
├── content/
│   ├── content.js           # Karakter animasyonları + kuyruk
│   └── content.css          # Keyframe animasyonları / kart stili
├── offscreen/
│   ├── offscreen.html       # Görünmez ses belgesi (MV3 offscreen)
│   └── offscreen.js         # Web Audio ile ton üretimi
├── popup/
│   ├── popup.html           # Arayüz
│   ├── popup.js             # Mod toggle, geri sayım, ayarlar
│   └── popup.css            # Popup stilleri
├── assets/
│   └── icon16/32/48/128.png # İkonlar (bildirim + eklenti)
└── README.md
```

## 🚀 Kurulum (Load unpacked)

1. Chrome'u aç ve adres çubuğuna **`chrome://extensions`** yaz, Enter'a bas.
2. Sağ üstteki **"Geliştirici modu" (Developer mode)** anahtarını **aç**.
3. Sol üstte beliren **"Paketlenmemiş öğe yükle" (Load unpacked)** butonuna tıkla.
4. Açılan pencerede bu projenin kök klasörünü (`manifest.json`'ın bulunduğu klasör) seç.
5. FocusBuddy artık eklenti listesinde görünür. Araç çubuğundaki 🎯 simgesine (gerekirse
   puzzle 🧩 menüsünden sabitleyerek) tıklayarak popup'ı aç.

> **Not:** Karakter animasyonları normal web sayfalarında görünür.
> `chrome://`, Chrome Web Store ve boş sekme gibi sayfalara content script
> enjekte edilemez — test ederken normal bir siteyi (ör. `example.com`) açık tut.

## 🔔 Bildirim İzni

İlk hatırlatmada Chrome sistem bildirimi göstermek isteyecektir. Bildirimleri
görmüyorsan işletim sistemi bildirim ayarlarından Chrome'a izin verildiğini kontrol et
(macOS: Sistem Ayarları → Bildirimler → Google Chrome).

## 🧪 Manuel Test Senaryoları

### Hızlı test (bekleme olmadan)
- Popup → **⚙️ Ayarlar** → **"Ayağa Kalk'ı Test Et"** ve **"Su İç'i Test Et"**
  butonları karakteri + bildirimi anında tetikler. Aktif sekmenin normal bir web
  sayfası olduğundan emin ol.
- İki test butonuna arka arkaya bas → karakterlerin **üst üste binmeyip kuyrukta**
  sırayla gösterildiğini doğrula.

### Pomodoro akışı (kısa sürelerle)
1. Ayarlar'dan çalışma süresini `1`, mola süresini `1` dk yap, **Kaydet**.
2. **🍅 Pomodoro Başlat** → geri sayımın `01:00`'dan azaldığını gör.
3. **Duraklat** → sayaç durur; **Devam Et** → kaldığı yerden sürer.
4. Çalışma bitince: **mola başlar**, "Ayağa Kalk" bildirimi + karakter tetiklenir,
   sayaç `1. Pomodoro` olur. (Çalışma başında ayağa-kalk tetiklenMEZ.)
5. **Sıfırla** → Normal Mod'a döner.

### Uzun mola & otomatik döngü
- Ayarlar'dan "Uzun mola sıklığı" = `2`, süreleri kısa yap. 2. pomodoro bitince
  faz rozetinin **"Uzun Mola"** olduğunu ve farklı sesin çaldığını doğrula.
- "Otomatik döngü"yü **kapat**, Kaydet. Bir faz bitince zamanlayıcının durup butonun
  **"Başlat"** olduğunu, tıklayınca sonraki fazın başladığını doğrula.

### Ses
- Ayarlar → "Ses efekti" açık → test butonlarına bas, ton duyulmalı. Kapatıp tekrar
  dene, ses gelmemeli. Ses seviyesi kaydırıcısını düşür → daha kısık çalmalı.

### Bildirim butonları
- "Su İç'i Test Et" → gelen bildirimde **"5 dk ertele"** butonuna bas → 5 dk sonra tekrar gelir.
- Pomodoro molası başladığında bildirimde **"Molayı atla"** → çalışma fazı hemen başlar.

### Klavye kısayolu
- Varsayılan: **Ctrl+Shift+U** (Mac: ⌘+Shift+U) başlat/duraklat, **Ctrl+Shift+Y** sıfırla.
- Değiştirmek için: `chrome://extensions/shortcuts`.

### Odak modu (site engelleme)
- Ayarlar → "Odak modunda engellenecek siteler" alanına `example.com` yaz, Kaydet.
- Pomodoro başlat (çalışma fazı). `example.com`'u aç → tam ekran **"Odak Modu Açık"**
  uyarısı çıkar. Molaya geçince/sıfırlayınca engel kalkar.

### Rahatsız etme
- Bir videoyu tam ekran yap, ardından test karakterini tetikle → karakter görünmez;
  tam ekrandan çıkınca gösterilir. ("Ses efekti"nden bağımsız; ayarlardan kapatılabilir.)

### Zamanlayıcı bağımsızlığı
- Ayarlar'dan su sıklığını `1` dk yapıp Pomodoro'yu başlat. Pomodoro çalışsa bile
  su hatırlatmasının ayrı şekilde geldiğini doğrula.

### Kalıcılık
- Pomodoro çalışırken popup'ı kapatıp tekrar aç → geri sayım kaldığı yerden devam eder.

### Alarmları inceleme (opsiyonel, geliştirici)
- `chrome://extensions` → FocusBuddy → **"service worker"** linkine tıkla (DevTools açılır).
- Konsolda `chrome.alarms.getAll(a => console.log(a))` ile aktif alarmları görebilirsin:
  - Pomodoro açıkken: `fb_pomodoro`, `fb_water` var; `fb_standup` **yok**.
  - Normal modda: `fb_standup`, `fb_water` var; `fb_pomodoro` **yok**.

## 🛠️ Teknik Notlar

- Service worker (MV3) uykuya dalabildiği için tüm zamanlayıcılar **`chrome.alarms`**
  ile kurulur; `setInterval/setTimeout` kullanılmaz.
- State → `chrome.storage.local`, ayarlar → `chrome.storage.sync`.
- Karakter tetikleme: `background.js` → `chrome.tabs.sendMessage` → `content.js`.
- Enjekte edilemeyen sayfalarda hata sessizce yutulur (eklenti çökmez).
