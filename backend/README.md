# Public and Admin API

Backend Express untuk grup Public dan Admin pada Development Plan. Branch ini memakai skema `database/database.sql` dari `develop`, dengan migrasi tambahan yang tersimpan di `database/migrations`.

## Integrasi frontend Student dan Advisor

Halaman dan cara mencoba tersedia di [panduan frontend](../frontend/README.md). Kontrak workflow yang dipakai:

| Endpoint (prefix `/api`)                              | Pemakaian                                                                         |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /student/project`                                | Metadata kelompok dan `my_membership`                                             |
| `GET /student/project/stages`                         | Configured forms (including Form 6), documents, comments, history, checklist, and `upload_limits` |
| `GET /student/stages/:stageNo/template`               | Unduh template DOCX untuk Form 1 sampai 5                                        |
| `GET /student/peer-review?stage_no=:stageNo`          | Kuesioner aktif, peer review untuk Form tersebut, dan progres kelompok             |
| `POST /student/peer-review`                           | Isi atau perbarui penilaian; body wajib menyertakan `stage_no`                     |
| `PUT /student/stages/:stageNo`                        | Group leader only: save configured form input values in `data`                    |
| `POST /student/stages/:stageNo/documents`             | Leader uploads group documents; each member may upload only their own `individual_report` |
| `POST /student/stages/:stageNo/submit`                | Pengumpulan oleh ketua; dokumen wajib diperiksa di server                         |
| `GET /documents/:id/file`                             | PDF melalui Bearer token dan izin kelompok/role                                   |
| `GET /advisor/groups`                                 | Daftar dengan `scope=mine/all`, keyword, status, periode, dan pagination          |
| `GET /advisor/groups/:projectId`                      | Detail workflow, `capabilities`, checklist, dan batas upload                      |
| `POST /advisor/stages/:submissionId/approve`          | Persetujuan Advisor/Admin; `note` dan `file` multipart opsional                    |
| `POST /advisor/stages/:submissionId/request-revision` | Revisi dengan `note` wajib; `file` multipart opsional                             |
| `POST /advisor/stages/:submissionId/comments`         | Komentar form; multipart `file` opsional untuk PDF, image, DOC/DOCX, atau TXT     |
| `GET /advisor/comments/:id/file`                      | Attachment komentar melalui endpoint berizin                                      |

Form 1 sampai 4 memerlukan setidaknya satu PDF aktif. Required documents are resolved from the project's period configuration, so Form 6 can require a Group Report plus one Individual Report per member. Missing documents produce `409 DOCUMENTS_INCOMPLETE`. Archived or infected files never satisfy a checklist.

Mahasiswa dapat mengunduh template DOCX yang sesuai dari halaman setiap Form, melengkapinya secara offline, lalu mengunggah hasil PDF. Template Form 1–5 berisi panduan proposal, system analysis, design, implementation, dan conclusion.

Admin mengelola deskripsi dan input tiap Form melalui `/admin/periods/:periodId/forms`. Konfigurasi tersimpan per periode, dan input mahasiswa disimpan pada data submission form tersebut. Tipe input yang tersedia adalah short text, long text, URL, number, date, checkbox, dan multiple choice. Persyaratan dokumen tetap dikelola terpisah melalui Batas file.

Setelah setiap form dikirim, setiap mahasiswa mengisi peer review untuk masing-masing anggota kelompok lainnya. Jika memilih No pada pertanyaan Yes/No, mahasiswa wajib memberikan alasan minimal 100 karakter. Peer review tiap form disimpan terpisah; semua anggota harus menyelesaikan review form sebelumnya agar form aktif berikutnya dapat dibuka. Persetujuan Advisor tetap diwajibkan. Pengiriman atau pengubahan draft form yang masih terkunci menghasilkan `409 PEER_REVIEW_INCOMPLETE`. Mengisi review sebelum form dikirim menghasilkan `409 FORM_NOT_SUBMITTED`. Kuesioner awal berisi tiga pertanyaan Yes/No yang dikelola Admin di menu Peer Review.

`max_pdfs_per_form` applies to generic form uploads. Typed checklists use one active file per type, or one per member for Individual Reports. A member cannot edit or submit group forms, upload group documents, or replace another member's report. Duplicate files without replacement return `409 DOCUMENT_ALREADY_EXISTS`. Admin size limits, the 100 MB hard upload limit, and total project quota still apply.

Setiap stage detail sekarang memuat `checklist: { items, complete, completed_count, required_count }`. `upload_limits` memuat `max_pdfs_per_form`, `total_project_mb`, `max_upload_mb`, dan `document_limits`. Frontend tidak perlu mengakses pengaturan Admin untuk menampilkan batas yang berlaku.

Form Advisor menyatukan komentar, permintaan revisi, dan persetujuan dalam satu form. Ketiganya dapat menyertakan satu attachment sampai 20 MB. Server memvalidasi extension, MIME type, dan magic bytes untuk PDF/image; lampiran keputusan ditautkan ke entri riwayatnya dan file hanya dapat dibaca oleh anggota proyek, Advisor/Admin yang berwenang.

## Menjalankan secara lokal

Jalankan dari root proyek dengan Node.js 22 atau lebih baru dan Docker Desktop.

```powershell
Copy-Item .env.example .env
docker compose up -d db
cd backend
npm ci
npm run db:migrate
npm run db:seed
npm start
```

Jika `.env` sudah ada, isi variabel yang belum tersedia tanpa menimpa konfigurasi tim. Ubah `JWT_ACCESS_SECRET` menjadi secret lokal. Server memakai port 4000 dan membaca `.env` di root repo. Migrasi juga bisa dipakai pada database yang sudah berisi skema tim. Setiap migrasi dijalankan sekali dalam transaksi dan tidak menghapus data lama.

`db:seed` adalah perintah khusus development. Seed bisa dijalankan ulang, mempertahankan password akun yang sudah dibuat, dan menambah data contoh yang belum ada. Tidak ada proses seed otomatis ketika server dimulai.

## Produksi: Docker Compose, Nginx, dan Cloudflare Tunnel

Stack produksi menjalankan PostgreSQL, API Node.js, frontend hasil build yang disajikan Nginx, serta `cloudflared`. Database hanya terhubung ke jaringan internal Docker; tidak ada port database, API, atau Nginx yang dipublikasikan ke host. Cloudflare Tunnel meneruskan trafik HTTPS publik ke `http://nginx:80`. Folder upload dan database memakai volume persisten.

Di Linux server, salin `production.env.example` menjadi `.env`, lalu ganti semua nilai `REPLACE_WITH_...`. Set `CORS_ORIGIN` ke origin HTTPS domain publik dan gunakan password acak berupa hex supaya aman di dalam URL database. `deploy.sh` dan `seed-production.sh` menolak template yang belum diganti. Contoh generator untuk password database dan JWT secret:

```sh
openssl rand -hex 32
```

Masukkan password database yang sama ke `POSTGRES_PASSWORD` dan bagian password di `DATABASE_URL`, dengan format `postgresql://capstone_app:<password-hex>@db:5432/capstone_prod`; URL memakai host `db` dan port `5432` agar API dan migrasi tersambung dari jaringan Compose. Isi `CLOUDFLARE_TUNNEL_TOKEN` dari dashboard Cloudflare. Konfigurasikan Public Hostname tunnel untuk domain Anda dengan service `http://nginx:80`. Jangan commit `.env`.

Deploy membangun image frontend/backend, menyalakan database, menerapkan migrasi, lalu menjalankan stack. Seed awal sengaja terpisah dan hanya dijalankan saat bootstrap:

```sh
chmod +x deploy.sh seed-production.sh
./deploy.sh
./seed-production.sh
```

`seed-production.sh` memerlukan `PROD_INITIAL_ADMIN_ID`, `PROD_INITIAL_ADMIN_NAME`, `PROD_INITIAL_ADMIN_EMAIL`, `PROD_INITIAL_ADMIN_PASSWORD`, dan `PROD_STUDENT_DEFAULT_PASSWORD`. Seed membuat Super Admin, program studi Informatika, Form 1–5, serta lima akun Student dengan ID `001202400001` sampai `001202400005` dan nama `Mahasiswa 1–5`. Tidak ada akun atau proyek demo. Password awal Student sama; bagikan dengan aman dan minta mereka menggantinya setelah login. Seed dapat diulang tanpa mengganti password akun yang sudah ada.

Jalankan `./deploy.sh` kembali untuk deploy berikutnya; script tidak menjalankan seed. `npm run db:seed` tetap khusus development. Cloudflare Tunnel menangani TLS publik, sedangkan Nginx menerima HTTP hanya di jaringan Docker. Pastikan ukuran upload yang diizinkan aplikasi juga sesuai batas upload paket/domain Cloudflare Anda.

## Data dummy

Daftar akun, password awal, proyek, dan contoh request tersedia di [DUMMY_DATA.md](DUMMY_DATA.md).

- Dua program studi, Informatika dan Sistem Informasi.
- Empat kategori, AI, Cyber Security, IoT, dan Health Care.
- Dua tahun ajaran dan lima tahap formulir.
- Satu Super Admin, dua staff, dan sebelas mahasiswa, termasuk akun khusus uji peer review.
- Delapan proyek berawalan `[DEMO]`, terdiri atas enam proyek terbit, satu draft, dan satu dalam review.
- Proyek kualitas udara memiliki anggota dari dua program studi untuk mencoba filter anggota.

Akun `DUMMY-ADMIN` memiliki role `super_admin`. Staff memakai ID `DUMMY-STAFF-1` dan `DUMMY-STAFF-2`, mahasiswa memakai `DUMMY-STUDENT-1` sampai `DUMMY-STUDENT-11`. Password awal adalah `CapstoneDemo123!`, atau nilai `DUMMY_PASSWORD` saat akun pertama kali dibuat. Password disimpan sebagai bcrypt hash. Thumbnail merujuk ke aset frontend yang sudah ada. Tautan video tetap kosong sampai URL video tersedia.

## Autentikasi Admin

Semua `/api/admin/*` membutuhkan header `Authorization: Bearer <access_token>`. Token memakai HS256 dan `JWT_ACCESS_SECRET`. Identitas diambil dari claim `sub`, dengan `userId` dan `id` didukung untuk integrasi modul Auth. Database harus berisi akun aktif dengan role `super_admin`. Claim role pada token tidak dipakai sebagai dasar izin.

Endpoint `POST /api/auth/login` menerima `{ "identifier": "DUMMY-ADMIN", "password": "CapstoneDemo123!" }` dan mengembalikan `accessToken`, `expiresIn` dalam detik, dan `user`. Form login frontend dapat memakai respons ini. Akun dinonaktifkan, password yang salah, dan identifier yang tidak dikenal menghasilkan 401. Endpoint membatasi percobaan login gagal sampai 20 per IP dalam 15 menit.

Untuk mencoba grup Admin melalui terminal, token pendek juga bisa dibuat langsung dari akun dummy.

```powershell
cd backend
$token = node scripts/dev-token.js
Invoke-RestMethod http://localhost:4000/api/admin/users -Headers @{Authorization="Bearer $token"}
```

`dev:token` berlaku 15 menit, hanya menerima akun berawalan `DUMMY-`, dan tidak tersedia ketika `NODE_ENV=production`. Perintah ini adalah utilitas development di terminal. Endpoint refresh dan logout masih menjadi integrasi modul Auth tim. Reset password menghapus refresh token milik pengguna. Access token yang sudah terbit tetap berlaku sampai kedaluwarsa.

## Format respons

Satu record atau konfigurasi dikembalikan dalam `{ "data": ... }`. Hasil list berhalaman juga menyertakan `pagination` dengan `page`, `limit`, `total`, dan `pages`. Default 20 record per halaman dan maksimum 100. ID database dikirim sebagai string agar BIGINT tidak kehilangan presisi.

Error memakai HTTP status dan `{ "message": "...", "error": { "code": "...", "message": "...", "details": [...] } }`. Status umum adalah 400 untuk input tidak valid, 401 untuk token tidak valid, 403 untuk role yang tidak diizinkan, 404 untuk record yang tidak tersedia, dan 409 untuk data duplikat atau relasi yang masih dipakai.

## Endpoint Public

| Method | Path                                | Fungsi                                                       |
| ------ | ----------------------------------- | ------------------------------------------------------------ |
| GET    | `/api/public/projects`              | Katalog proyek yang `is_published = true`                    |
| GET    | `/api/public/projects/:id`          | Detail satu proyek terbit                                    |
| GET    | `/api/public/categories`            | Kategori aktif                                               |
| GET    | `/api/public/study-programs`        | Daftar program studi                                         |
| GET    | `/api/public/periods`               | Daftar periode untuk filter katalog                          |
| GET    | `/api/public/projects/:id/comments` | Komentar yang terlihat pada proyek terbit, dengan pagination |

Parameter katalog dapat digabungkan.

| Parameter          | Contoh    | Perilaku                                                             |
| ------------------ | --------- | -------------------------------------------------------------------- |
| `keyword`          | `sensor`  | Pencarian judul dan overview, tanpa membedakan huruf besar dan kecil |
| `study_program_id` | `1`       | Cocok jika salah satu anggota memiliki program studi ini             |
| `category_id`      | `1`       | Satu kategori                                                        |
| `category_ids`     | `1,3`     | Satu atau lebih kategori, cocok dengan salah satunya                 |
| `period_id`        | `1`       | Satu periode akademik                                                |
| `page`, `limit`    | `1`, `20` | Pagination                                                           |

`category_ids` juga menerima parameter berulang seperti `category_ids=1&category_ids=3`. Wildcard `%` dan `_` pada keyword diperlakukan sebagai teks biasa. Katalog berurutan dari proyek terbaru. Setiap proyek hanya muncul sekali walau cocok dengan beberapa anggota atau kategori.

Respons proyek berisi `id`, `title`, `overview`, `team_name`, `thumbnail_url`, `youtube_url`, `form4_video_url`, `created_at`, `period`, `advisor`, `categories`, dan `members`. Anggota berisi nama, penanda ketua, dan program studi. Student/staff ID, email, password, isi tahap formulir, dan file dokumen tidak masuk ke respons Public. Proyek yang tidak terbit mengembalikan 404, termasuk ketika ID dibuka langsung.

## Endpoint Admin

| Method                  | Path                                  | Body atau parameter                                                                  |
| ----------------------- | ------------------------------------- | ------------------------------------------------------------------------------------ |
| GET                     | `/api/admin/users`                    | `page`, `limit`, `keyword`, `role`, `is_active` opsional                             |
| GET                     | `/api/admin/session`                  | Validasi sesi dan identitas Super Admin                                              |
| GET                     | `/api/admin/lookups`                  | Staff aktif untuk pilihan advisor                                                    |
| POST                    | `/api/admin/users`                    | `student_staff_id`, `name`, `role`, `password`, `study_program_id`, `email` opsional |
| PATCH                   | `/api/admin/users/:id`                | `name`, `role`, `study_program_id`, `email`, `is_active`                             |
| POST                    | `/api/admin/users/import`             | `{ "students": [...] }`, `{ "csv": "..." }`, atau raw `text/csv`                     |
| POST                    | `/api/admin/users/sync`               | Mengambil data dari `CAMPUS_API_URL` yang dikonfigurasi server                       |
| POST                    | `/api/admin/users/:id/reset-password` | `{ "new_password": "..." }`                                                          |
| PATCH                   | `/api/admin/projects/:id/advisor`     | `{ "advisor_id": "..." }`, harus staff aktif                                         |
| GET                     | `/api/admin/projects`                 | Daftar seluruh proyek dengan filter `keyword`, `status`, `page`, `limit`             |
| GET                     | `/api/admin/groups`                   | Daftar grup/proyek dengan filter periode, advisor, status, keyword, dan pagination    |
| GET                     | `/api/admin/groups/candidates`        | `period_id`, `keyword`, `page`, `limit`; mahasiswa aktif yang belum masuk grup pada periode itu |
| POST                    | `/api/admin/groups`                   | `title`, `team_name`, `period_id` wajib; advisor opsional; `student_ids` dan `leader_id` opsional untuk grup kosong |
| POST                    | `/api/admin/groups/:projectId/members`| `student_ids`, `remove_student_ids`, dan `leader_id`; dapat menambah/meng-unassign anggota serta mengubah ketua |
| PATCH                   | `/api/admin/projects/:id/status`      | Override status, dengan `status` dan `reason`                                        |
| POST                    | `/api/admin/projects/:id/unpublish`   | Batalkan publikasi, dengan `reason`                                                  |
| GET                     | `/api/admin/projects/:id/history`     | Riwayat administrasi status dan advisor                                              |
| GET                     | `/api/admin/comments`                 | Daftar komentar, filter `is_hidden`, pagination                                      |
| PATCH                   | `/api/admin/comments/:id`             | Ubah visibilitas dengan `{ "is_hidden": true }`                                      |
| GET, POST               | `/api/admin/categories`               | POST menerima `name`, `is_active` opsional                                           |
| GET, PATCH, PUT, DELETE | `/api/admin/categories/:id`           | DELETE menonaktifkan kategori dan mempertahankan relasi proyek                       |
| GET, POST               | `/api/admin/study-programs`           | POST menerima `name`                                                                 |
| GET, PATCH, PUT, DELETE | `/api/admin/study-programs/:id`       | Penghapusan yang masih direferensikan menghasilkan 409                               |
| GET, POST               | `/api/admin/periods`                  | POST menerima `academic_year` seperti `2026/2027`                                   |
| GET, PATCH, PUT, DELETE | `/api/admin/periods/:id`              | Periode berdasarkan satu tahun ajaran                                               |
| GET, PUT                | `/api/admin/periods/:id/forms`        | Baca dan simpan nama, deskripsi, input, tenggat, penalti, dan status Form per periode |
| POST                    | `/api/admin/periods/:id/forms`        | Tambahkan Form pada periode tersebut                                                |
| PATCH, DELETE           | `/api/admin/periods/:id/forms/:stageId` | Ubah atau hapus konfigurasi Form per periode                                     |
| GET, PATCH              | `/api/admin/settings`                 | Batas total proyek dan tipe/batas setiap dokumen                                     |
| GET                     | `/api/admin/audit-logs`               | `page`, `limit`, `user_id`, `action` opsional                                        |

Role yang diterima adalah `student`, `staff`, dan `super_admin`. Akun student membutuhkan `study_program_id`. Password minimal delapan karakter dan maksimal 72 byte UTF-8 karena batas bcrypt. PATCH membutuhkan setidaknya satu field. Field yang tidak dikenal ditolak. Semua mutasi Admin menulis audit dalam transaksi yang sama dengan perubahan data.

Grup direpresentasikan oleh satu baris `projects`; anggotanya tersimpan di `project_members`, jadi tabel `groups` terpisah tidak digunakan. Admin dapat membuat grup tanpa anggota, lalu menugaskan mahasiswa dari halaman grup/proyek. Grup yang dibuat bersama anggota memerlukan satu ketua yang dipilih dari anggota tersebut. Jika grup belum memiliki ketua, mahasiswa pertama yang ditambahkan otomatis menjadi ketua. Saat assignment, Admin dapat mempertahankan atau mengubah ketua, termasuk memilih ketua tanpa menambah mahasiswa, serta meng-unassign anggota. Jika ketua di-unassign sementara anggota lain tersisa, Admin wajib memilih ketua pengganti. Penghapusan keanggotaan bersifat soft removal agar dokumen dan riwayat lama tetap tertaut; mahasiswa yang di-unassign dapat ditempatkan kembali. Penugasan hanya menerima mahasiswa aktif dengan program studi dan mencegah mahasiswa masuk ke lebih dari satu grup pada periode akademik yang sama.

## Panel Super Admin

Buka `http://localhost:5173/admin/users`, kemudian login dengan akun Super Admin. Login Super Admin mengarah ke panel. Pengunjung tanpa token diarahkan ke login. Akses staff dan mahasiswa ditolak oleh server.

Menu panel mencakup Pengguna, Proyek, Kategori, Program studi, Periode, Batas file, Komentar, dan Audit log. Impor mahasiswa dan sinkronisasi kampus tersedia dari halaman Pengguna. Semua halaman memakai API dan PostgreSQL. Katalog publik juga membaca API sehingga perubahan master data dan publikasi tampil pada kunjungan berikutnya.

Perubahan role staff yang masih menjadi advisor ditolak sampai proyeknya dialihkan. Sistem juga mempertahankan setidaknya satu Super Admin aktif. Override status membutuhkan alasan. Status `approved` otomatis menjadi `published` dan mengaktifkan publikasi. Unpublish menyimpan status `approved` dengan `is_published = false`. Riwayat tahap terakhir dan audit diperbarui dalam transaksi yang sama. Komentar yang disembunyikan tidak dikembalikan oleh endpoint komentar publik.

### Import dan campus sync

Contoh CSV berikut memakai ID program studi yang tersedia di database.

```csv
student_staff_id,name,study_program_id,email,password
STUDENT-2026-001,Demo Mahasiswa Baru,1,demo@example.invalid,CapstoneDemo123!
STUDENT-2026-002,"Demo Mahasiswa, Dua",2,,
```

Respons import dan sync berisi `{ "data": { "created": 2, "updated": 0 } }`. Maksimal 1000 mahasiswa per batch. Semua baris divalidasi sebelum transaksi. Kesalahan satu baris membatalkan seluruh batch. Identifier yang sama memperbarui nama, program studi, dan email mahasiswa, sambil mempertahankan password, status aktif, dan role. Identifier milik staff atau admin menghasilkan 409. Duplikat identifier di dalam satu batch ditolak.

Mahasiswa baru tanpa password mendapat `password_hash = null`, untuk ditangani alur first login oleh modul Auth. Import hanya menerima mahasiswa sehingga CSV tidak dapat menaikkan role. Program studi yang tidak dikenal harus ditambahkan melalui master data terlebih dahulu.

Campus API belum memiliki kontrak yang disertakan dalam dokumen. Adapter awal mengharapkan JSON `{ "students": [...] }` dengan field yang sama seperti CSV, menggunakan `study_program_id` lokal. Kontrak ini perlu dicocokkan saat endpoint kampus tersedia. `CAMPUS_API_TOKEN` opsional dikirim sebagai Bearer token. Endpoint sync memakai timeout 15 detik dan mengembalikan 503 jika URL belum dikonfigurasi, atau 502 jika upstream gagal. Tidak ada data yang tersimpan pada kegagalan upstream.

### Pengaturan file

```json
{
  "total_project_mb": 300,
  "document_limits": {
    "group_report": { "extensions": ["pdf"], "max_mb": 40 }
  }
}
```

PATCH menggabungkan pengaturan yang dikirim dengan nilai sebelumnya. Setiap entry dokumen yang diubah memerlukan `extensions` dan `max_mb`. Daftar tipe dokumen dan nilai awal mengikuti sepuluh dokumen dalam BRD. Modul upload tim dapat membaca `system_settings.value` untuk menerapkan batas terbaru pada setiap upload. Pengubahan settings tersedia tanpa restart server.

## Pengujian

```powershell
cd backend
$env:TEST_DATABASE_URL = 'postgres://capstone:capstone@localhost:5432/capstone'
npm test
```

Tes memakai PostgreSQL asli dengan schema terpisah yang dibuat dan dihapus oleh suite. Tes mencakup pembatasan Public, filter gabungan, otorisasi Admin, CRUD, impor atomik dan retry, sync, reset password, penetapan advisor, settings, dan audit. Tidak ada seed atau migrasi yang dijalankan pada schema aplikasi oleh suite. Endpoint `/api/health` mengecek koneksi database.
