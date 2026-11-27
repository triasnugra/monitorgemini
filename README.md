# MonitorGemini — 8-Engine Scalping Dashboard (@eliz883)

URL Live: **`https://triasnugra.github.io/monitorgemini/`**

Website monitoring ini dirancang **100% tanpa server/laptop** (cukup upload ke repo `triasnugra/monitorgemini` dan biarkan **GitHub Actions** yang menjalankan sinkronisasi & publish ke **GitHub Pages**).

---

## Cara Upload & Publish ke `triasnugra/monitorgemini` (Tinggal Klik)

1. **Buat Repository Baru** di GitHub bernama **`monitorgemini`** (Public atau Private).
2. **Ekstrak** file `monitorgemini-github-ready.zip` di HP atau laptop Anda.
3. Buka repo **`triasnugra/monitorgemini`** -> klik **Add file** -> **Upload files**, lalu tarik/pilih **semua file dan folder hasil ekstrak** (`index.html`, `style.css`, `app.js`, `package.json`, `README.md`, `.github/`, `config/`, `data/`, `scripts/`) -> klik **Commit changes**.
4. **Aktifkan GitHub Pages**:
   - Masuk ke tab **Settings** -> menu **Pages** (di sidebar kiri).
   - Pada bagian **Build and deployment -> Source**, ubah menjadi **GitHub Actions**.
5. **Beri Izin Otomasi ke GitHub Actions**:
   - Masuk ke **Settings** -> **Actions** -> **General**.
   - Gulir ke bawah ke **Workflow permissions**, pilih **Read and write permissions**, lalu klik **Save**.
6. **Jalankan Pertama Kali**:
   - Buka tab **Actions** -> klik **Build, Sync 8 Engines & Publish MonitorGemini** -> klik **Run workflow**.
   - Tunggu ~30 detik sampai centang hijau, lalu buka **`https://triasnugra.github.io/monitorgemini/`**.

---

## Cara Menghubungkan 8 Mesin (`sc`, `sctn`, `sctnv2`, `sctnv3`, `sctnv4`, `scv2`, `scv5`, `scv6`)

- Semua sumber data ke-8 mesin sudah dikonfigurasi di **`config/machines.json`**.
- Setiap **15 menit**, GitHub Actions akan otomatis menarik data terbaru dari ke-8 mesin, menyaringnya dengan aturan ketat **@eliz883** (*No trigger, no trade*, cek *tight stop*, cek R:R, dan cek jadwal FOMC/CPI/NFP), lalu memperbarui tampilan website secara otomatis.
- Format field tanggal yang dibaca dari setiap mesin:
  - `tanggal_analisis`: Waktu sinyal analisis dibuat (format ISO UTC, contoh `"2026-11-28T03:35:00Z"`).
  - `tanggal_hasil_analisis`: Waktu hasil TP/SL tercapai (isi `null` jika masih berjalan).
