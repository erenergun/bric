# Briç skor defteri

Briç masası için ortak ve canlı bir skor defteri. Telefona web uygulaması olarak yüklenir. Veriler Firebase Firestore'un ücretsiz planında tutulur.

## Dosyalar

- `index.html`: Ekranlar ve stiller.
- `app.js`: Uygulamanın mantığı. Burada şunlar var:
  - zon ve oyun sonu,
  - ortaklık tablosu (Toplam, Genel Toplam),
  - canlı eşitleme,
  - yedek alma.
- `awake.js`: Uygulama açıkken ekranın kapanmasını önler.
- `config.js`: Firebase web ayarları.
- `fb.js`: Firebase SDK'sı (13.4.0), tek dosyaya paketlenmiş hali.
- `manifest.webmanifest`, `sw.js`, `icons/`: Ana ekrana yükleme ve çevrimdışı açılış için gerekenler.
- `firestore.rules`: Firestore güvenlik kuralları. Firebase konsolunda Rules sekmesine yapıştırılır.

## Veri yapısı

Her şey `masalar/{masaKodu}/` altında duruyor:

- `ayar/genel`: oyuncular, devreden toplamlar, sezon.
- `rubbers/{id}`: tek bir oyun. Alanları:
  - `date` (YYYY-MM-DD),
  - `L` ve `R` (iki ikili),
  - `entries` (puan girişleri: `s` taraf, `alt` alt mı üst mü, `p` puan, `t` zaman, `by` giren kişi),
  - `fin` (oyun bitti mi).
- `presence/{cihaz}`: o an uygulamayı kimin açık tuttuğu.

Masa kodu sadece WhatsApp ile gönderilen linkte bulunur (`#m=...`). Depoda kodun kendisi ya da özeti yoktur; uygulama kodu Firebase'de karşılığı var mı diye bakarak doğrular.
