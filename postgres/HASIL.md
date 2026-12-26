# XØRATH · Satu antrean, delapan keputusan

**Rekomendasi untuk hackathon Boxd** — Mulai dari pesanan yang dijanjikan seharga US$76,06. Perlihatkan dua transaksi yang sama-sama menunggu lock, lalu biarkan juri memilih transaksi yang akan dibatalkan. Buka hasil dari VM yang menjalankan pilihan itu. Pertahankan pilihan ketika berpindah kasus.

[Tampilan interaktif offline](index.html#prices) · [Daftar 128 cabang](results.csv) · [Prosedur](REPRODUCE.md) · [Naskah presentasi](ASK-THE-JURY.md)

## Masalah yang diselesaikan

PostgreSQL bisa mengantrekan perubahan skema di belakang transaksi yang sedang membaca. Permintaan sesudahnya bisa terhalang oleh operasi yang masih menunggu. Mekanisme tersebut dijelaskan di [dokumentasi pg_blocking_pids](https://www.postgresql.org/docs/17/functions-info.html) dan [contoh antrean migrasi Xata](https://xata.io/blog/migrations-and-exclusive-locks). Kami mereproduksi polanya menggunakan PostgreSQL 17.12 asli dan katalog buatan sendiri.

Di setiap percobaan, lima koneksi lokal berada dalam satu guest. Satu pekerja selesai menghitung ranking pencarian dan berhenti tepat sebelum commit. Dua sesi meminta lock eksklusif. Di belakangnya ada satu pembeli dan satu checkout. Virtax mengambil Point dengan proses, memori kernel, disk dan klien di dalam guest. Delapan VM menerima salinan masing-masing dan menjalankan tindakan berbeda. Setiap VM memiliki satu vCPU, RAM 1 GiB, disk dan jaringan terpisah.

## Mengapa aturan tetap gagal

Dalam empat percobaan harga, dua feed sudah menyimpan perubahan dalam transaksi masing-masing. Keduanya sedang menjalankan perintah LOCK TABLE yang sama. Koneksi pemeriksa yang terpisah belum bisa membaca baris tersebut. Empat kasus mempunyai bentuk kueri dan hubungan pemblokir yang sama. Waktu dan identitas sistem berbeda antarinsiden.

Harga awal US$76,31. Janji kepada pembeli sebesar US$76,06. Angka di bawah merupakan harga pesanan setelah commit pekerja. Empat variasi rollback pada setiap kasus juga diuji dan gagal mempertahankan ranking.

| Kasus | Biarkan keduanya | Batalkan A | Batalkan B | Batalkan keduanya | Keputusan |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 | 76,05 | 76,30 | 76,06 | 76,31 | Batalkan B |
| 2 | 76,05 | 76,06 | 76,30 | 76,31 | Batalkan A |
| 3 | 76,06 | 76,26 | 76,11 | 76,31 | Biarkan keduanya |
| 4 | 76,05 | 76,29 | 76,07 | 76,31 | Tolak semua |

Modul [pemilih](src/price/rule.mjs) hanya menerima janji harga, keadaan awal, kesamaan sesi, dan hasil tindakan. Berkas fixture tersimpan untuk audit. Pemilih tidak menerima nilai tersembunyi per feed atau nama tindakan. Tanpa tepat satu hasil sah, ia tidak memilih VM. Pada kasus penolakan, pesanan simulasi tetap ada di salinan uji. Tidak ada cabang yang dipromosikan ke sumber.

## Uji delapan lawan delapan

| Run | Produk | Virtax (d) | SQL (d) | Checkpoint biner (d) | SQL ÷ Virtax | Biner ÷ Virtax |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| qb1 | 20.000 | 12,600 | 42,231 | 35,183 | 3,35× | 2,79× |
| qb2 | 300.000 | 21,191 | 114,681 | 57,338 | 5,41× | 2,71× |

**Pada 300.000 produk, delapan cabang Virtax memerlukan 21,191 detik.** Delapan replay SQL memerlukan 114,681 detik. Itu rasio 5,41× untuk SQL dan 2,71× untuk checkpoint biner. Target 5× terhadap kedua pembanding sekaligus belum tercapai.

Satu batch per metode dan ukuran pada host kedua. Kolom waktu dalam detik. Setiap batch menjalankan delapan tindakan, memilih kandidat, lalu mengirim ulang pesanan dari klien baru. Urutan metode adalah biner, Virtax, SQL pada qb1 dan SQL, Virtax, biner pada qb2. Virtax membayar waktu capture dan penghentian VM dalam hitungan. Dua kontrol mendapat citra disk dan input yang sudah disiapkan. SQL menghitung ulang ranking. Checkpoint biner memuat hasil yang sengaja diekspor sebelum Point. Kedua kontrol memulai guest dan PostgreSQL baru kemudian membentuk antrean yang serupa.

Perbandingan tersebut mencakup startup guest, inspeksi dan waktu orkestrasi. Basis data hangat yang telah disediakan sebelumnya bisa lebih cepat. Mesin dan cache dipakai berurutan. Satu batch per ukuran belum cukup untuk menyimpulkan percepatan umum. Rasio berlaku untuk pekerjaan yang diukur. Jika hanya hasil akhir yang diperlukan, perhitungan ulang atau checkpoint aplikasi juga layak.

## Enam insiden migrasi

| Run | Produk | Delapan tindakan (d) | Satu restore (d) | Satu replay SQL (d) | Satu checkpoint biner (d) |
| --- | ---: | ---: | ---: | ---: | ---: |
| qa1 | 20.000 | 14,615 | 4,665 | 10,961 | 10,216 |
| qa2 | 20.000 | 16,039 | 4,302 | 11,124 | 10,233 |
| qa3 | 20.000 | 13,058 | 4,418 | 11,564 | 9,573 |
| qa4 | 20.000 | 15,605 | 4,000 | 13,168 | 9,973 |
| qa5 | 20.000 | 16,575 | 4,423 | 12,242 | 11,327 |
| qscale | 300.000 | 28,335 | 9,784 | 46,660 | 15,542 |
| Median qa1–qa5 | 20.000 | 15,605 | 4,418 | 11,564 | 10,216 |

Angka satu cabang mengasumsikan tindakan yang benar sudah diketahui. Kolom pertama menilai delapan tindakan. Penghitungan ulang ranking untuk audit dilakukan sesudah keputusan dan tidak masuk waktu pemilihan. Dalam enam insiden, hanya pembatalan kedua migrasi yang menjaga tiga kolom katalog, menyelesaikan kedua permintaan asli sebelum commit pekerja dan mempertahankan seluruh ranking. Commit terlalu cepat memberi jumlah pesanan dan ranking yang sama, tetapi menambahkan dua kolom yang tidak diizinkan. Membatalkan permintaan pelanggan lalu melakukan rollback pada sesi admin tidak mengembalikan kueri yang sudah dibatalkan.

- **qa1–qa3 dan qscale** menghentikan VM sumber sebelum membuat delapan salinan.
- **qa4** mempertahankan sumber, memeriksa ulang grafik lock, lalu menguji tindakan terpilih pada transaksi sumber yang sama.
- **qa5** mengubah antrean sebelum pemeriksaan ulang. Controller menahan tindakan lama. Pemeriksaan dan penerapan masih terpisah sehingga perubahan di antara keduanya tetap mungkin terjadi.
- **qscale** memakai 300.000 produk. Percobaan skala pertama pada host awal hanya menyisakan log lokal. Tabel memakai pengulangan yang mempunyai bukti lengkap di host kedua.

## Batas klaim

- Percobaan memakai dua host Boxd privat secara berurutan. Tidak ada failover antarhost. Pada host pertama lima run utama dan dua kontrol Linux disalin sebelum TTL. Host itu terhapus otomatis. Inventaris global akhir di evidence/inventory.txt berasal dari host kedua. Setiap run utama juga menyimpan inventaris sumber daya bertanda miliknya sendiri.
- Restart disk berhasil memulihkan database dan data yang sudah commit. Lima sesi asal hilang dan baris yang belum commit tidak muncul. [Ekspor snapshot PostgreSQL](https://www.postgresql.org/docs/17/functions-admin.html) memberi tampilan data untuk transaksi lain. Dalam uji ini pengimpor melihat nol ranking dari transaksi tertunda. Sesudah restart ID snapshot lama ditolak. pg_dump dengan batas tunggu 400 ms gagal mendapat lock. Nilai timeout ini dipilih penguji.
- Salinan proses pengendali lewat fork masih mengakses database induk. [CRIU](https://criu.org/Checkpoint/Restore) 4.2 gagal melakukan dump awal karena SysV shared memory, kemudian berhasil memulihkan satu pohon proses setelah memakai namespace IPC terpisah. Grafik lock pulih meskipun nomor inode socket berubah. Pengukuran ini memakai PostgreSQL 18.7 di Ubuntu, satu filesystem, tanpa delapan salinan paralel. Ini pembanding kemampuan dan tidak dipakai untuk rasio waktu.
- Seluruh pelanggan adalah klien psql sintetis di dalam guest. Klien luar tidak ikut dipindahkan. Data masuk dan titik berhenti sengaja dikendalikan. Log lengkap membuat penghitungan ulang mungkin. Jika masalahnya sudah dipahami, pembatalan langsung dapat lebih cepat. Nilai Virtax di sini adalah menguji beberapa keputusan yang saling bertentangan dari satu keadaan hidup tanpa mengulangi permintaan pelanggan pada sistem asal.
- Pengukuran dan bukti berasal dari operator. Pemeriksa offline memvalidasi konsistensi, transkrip dan checksum. Tidak ada pengesahan independen oleh Boxd. Eksperimen ini menjadi fitur utama XØRATH 9.2.
