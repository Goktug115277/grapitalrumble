# 🥊 GRAPITAL RUMBLE — 3D Brawler Battle Royale

**Grapital Rumble**, Rumbleverse'ten ilham alan, **1.36 km** çapındaki canlı **Grapital City** adasında geçen 3D aksiyon & güreş Battle Royale oyunudur.

🌐 **Web Sürümü:** https://grapitalrumble.vercel.app

## ✨ Özellikler
- **1.36 km Canlı Grapital City:** 9 bölge, 8 farklı mimari bina tipi, gökyüzü köprüleri, palmiyeli bulvarlar, stadyum tribünleri, zeplin ve plaj.
- **Rumbleverse Öncelik & Dövüş Sistemi:** 12 özel hareket (`Javelin Mızrak`, `Elmas Kıran`, `Yunus Dalışı`, `Kozmik Şut`, `Izuna Çakışı`, `Dev Savurma`, `Süper Aparkat`, vb.), `Q / E` beceri kitabı slot seçimi, blok kırma, çarpışma (Clash), duvara yapıştırma, havada Air-Dodge (`V`) ve Süperstar Modu (`G`).
- **4 Bot Zorluğu:** `Kolay`, `Normal`, `Zor`, **`🔥 Ultra`** + Paraşütlü Altın Hava Yardımları.
- **Tam Ekran Taktik Harita (`Tab`) & Canlı Kombo Sayacı.**
- **Fedora Linux Native `.rpm` Uygulaması:** Donanım GPU hızlandırmalı tam ekran yerel masaüstü uygulaması.

## ⌨️ Kontroller
- **W A S D** — Hareket · **Shift** — Koş / Uçan Tekme
- **Sol Tık** — 3'lü Kombo · Havada: **Gökyüzü Dirseği**
- **Sağ Tık** — Kırmızı Blok Kıran Kapma (Suplex) · Süperstar'da **Süperstar Suplex**
- **Q / E** — Özel Hareketler · **C / Ctrl** — Blok · **V** — Takla / Havada Air-Dodge
- **Space** — Zıpla / Duvara Yaslanıp Basılı Tut = **Gökdelene Tırman**
- **F** — Eşya / Beceri Kitabı Al (`Q / E` Slot Seç) · **1-4** — Tavuk Ye
- **G** — Süperstar Modu · **T** — Şampiyon Pozu · **Tab** — Tam Ekran Harita · **M** — Ses

## 📦 Yerel Çalıştırma & Fedora `.rpm` Derleme
```bash
# Yerel web sunucusu
python3 server.py

# Fedora .rpm paketi oluşturma
python3 packaging/build_rpm.py 1.0.0 1
sudo dnf install ./dist/grapital-rumble-1.0.0-1.noarch.rpm
```
