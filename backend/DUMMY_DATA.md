# Data Dummy Capstone

Data contoh ini dipakai untuk mencoba katalog Public dan panel Super Admin di lingkungan development. Seed membuat 14 akun, delapan proyek, empat kategori, dua program studi, tiga periode akademik, lima tahap formulir, dan dua komentar untuk uji moderasi.

Seed juga menyediakan kuesioner Peer Review Yes/No. Setiap mahasiswa menilai anggota lain; semua anggota harus menyelesaikan penilaian sebelum form berikutnya terbuka.

## Akun pengujian

| Role        | Student atau staff ID                       | Nama                       |
| ----------- | ------------------------------------------- | -------------------------- |
| Super Admin | `DUMMY-ADMIN`                               | Demo Super Admin           |
| Staff       | `DUMMY-STAFF-1`                             | Demo Advisor Satu          |
| Staff       | `DUMMY-STAFF-2`                             | Demo Advisor Dua           |
| Mahasiswa   | `DUMMY-STUDENT-1` sampai `DUMMY-STUDENT-10` | Demo Mahasiswa 1 sampai 10 |
| Mahasiswa   | `DUMMY-STUDENT-11`                          | Demo Peer Review Student  |

Password awal semua akun adalah **`CapstoneDemo123!`**. Jika `DUMMY_PASSWORD` di `.env` diubah sebelum seed pertama, akun baru memakai nilai tersebut. Seed yang dijalankan ulang mempertahankan password akun yang sudah ada. Password di database disimpan sebagai bcrypt hash.

Email contoh memakai domain `example.invalid`. Identifier, nama, dan kredensial pada dokumen ini digunakan untuk data development.

## Proyek

Judul di database memiliki awalan `[DEMO]`.

| Judul proyek                      | Tim            | Kategori         | Program studi anggota            | Status         |
| --------------------------------- | -------------- | ---------------- | -------------------------------- | -------------- |
| Stasiun Pengisian Daya Surya      | Arunika        | IoT              | Informatika                      | `published`    |
| Pemantauan Hidroponik             | Akar Lab       | IoT              | Informatika                      | `published`    |
| Monitor Denyut Nadi Portabel      | Nadi Lab       | Health Care      | Informatika                      | `published`    |
| Penyortir Barang Otomatis         | Lini Mekanik   | AI               | Informatika                      | `published`    |
| Peta Transit Aksesibel            | Lintas Kota    | AI               | Sistem Informasi                 | `published`    |
| Sensor Kualitas Udara Ruang       | Ruang Bernapas | IoT, Health Care | Sistem Informasi dan Informatika | `published`    |
| Analisis Keamanan Jaringan Kampus | Demo Security  | Cyber Security   | Informatika                      | `draft`        |
| Asisten Penjadwalan Ruang         | Demo Review    | AI               | Sistem Informasi                 | `submitted`    |

Katalog Public menampilkan enam proyek terbit. Dua proyek lainnya dipakai untuk mengecek bahwa proyek yang belum dipublikasikan menghasilkan 404 pada endpoint detail publik. Advisor awal semua proyek adalah `DUMMY-STAFF-1`. Akun `DUMMY-STAFF-2` dapat dipakai untuk mencoba penggantian advisor melalui Admin.

## Master data

- Kategori meliputi AI, Cyber Security, IoT, dan Health Care.
- Program studi meliputi Informatika dan Sistem Informasi.
- Periode meliputi tahun ajaran 2025/2026 dan 2026/2027.
- Tahap formulir default meliputi Form 1 sampai Form 5; Form 6 dapat ditambahkan dan dikonfigurasi per periode oleh Admin.

ID numerik mengikuti database setempat. Gunakan respons seed atau endpoint master data untuk mendapatkan ID yang akan dipakai dalam request.

## Membuat data dummy

Jalankan dari root proyek setelah `.env` dan dependensi backend tersedia.

```powershell
docker compose up -d db
cd backend
npm run db:migrate
npm run db:seed
npm start
```

Seed bisa dijalankan ulang untuk menambah data contoh yang belum tersedia. Nilai file limit awal mengikuti BRD, termasuk batas total 300 MB per proyek.

## Login dan akses Admin

Buka `http://localhost:5173/login`, kemudian masukkan akun demo dengan password awal. Setelah berhasil, Super Admin diarahkan ke `/admin/users`, Staff ke `/advisor`, dan Student ke `/student`. Access token hanya disimpan di memori browser; sesi dipulihkan menggunakan refresh cookie HttpOnly.

Untuk mencoba upload mulai dari Form 1, gunakan `DUMMY-STUDENT-7`, ketua proyek Demo Security. Advisor kelompok ini adalah `DUMMY-STAFF-1`. `DUMMY-STUDENT-1` sampai `DUMMY-STUDENT-8` menjadi ketua delapan proyek sesuai urutan tabel di atas. `DUMMY-STUDENT-10` menjadi anggota tambahan Sensor Kualitas Udara Ruang, sementara `DUMMY-STUDENT-11` menjadi anggota tambahan proyek Demo Review untuk mencoba peer review bersama `DUMMY-STUDENT-8`. `DUMMY-STUDENT-9` belum ditempatkan pada kelompok pada seed baru.

Seed tidak mengunggah file PDF fisik. Dokumen pengujian harus diunggah melalui halaman form. Form 5 menampilkan dokumen akhir yang dikonfigurasi, dan Form 6 dapat menampilkan Group Report serta Individual Report untuk setiap anggota. Data lama yang sudah ada tidak direset oleh seed.

Untuk mencoba endpoint Admin melalui PowerShell, jalankan contoh berikut setelah backend aktif.

```powershell
$credentials = @{
    identifier = 'DUMMY-ADMIN'
    password = 'CapstoneDemo123!'
} | ConvertTo-Json

$login = Invoke-RestMethod `
    -Method Post `
    -Uri 'http://localhost:4000/api/auth/login' `
    -ContentType 'application/json' `
    -Body $credentials

$headers = @{ Authorization = "Bearer $($login.accessToken)" }
Invoke-RestMethod 'http://localhost:4000/api/admin/users' -Headers $headers
```

Access token berlaku 15 menit. Mahasiswa dan staff dapat login, sementara endpoint `/api/admin/*` memerlukan akun Super Admin aktif. Token development juga dapat dibuat dari direktori `backend` dengan `node scripts/dev-token.js`.

## Sumber data aplikasi

Frontend katalog dan panel Admin membaca API yang terhubung ke PostgreSQL. Data contoh dibuat oleh `backend/scripts/seed.js`. Perubahan publikasi atau visibilitas komentar di panel terlihat saat katalog atau detail proyek dimuat kembali. Tautan API katalog tersedia di `http://localhost:4000/api/public/projects`.

Panduan kontrak Public dan Admin tersedia di [README backend](README.md).
