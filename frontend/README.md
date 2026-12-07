# Capstone frontend

React, React Router, dan Vite untuk katalog, Student, Advisor, dan Super Admin President University.

## Menjalankan lokal

PostgreSQL pada Docker Compose memakai port **5433**. Sesuaikan `DATABASE_URL` di `.env` root. Backend memakai port 4000, frontend memakai port 5173.

Terminal backend, dari root repository:

```powershell
docker compose up -d db
cd backend
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

Terminal frontend:

```powershell
cd frontend
npm ci
npm run dev
```

`VITE_API_URL` dapat diatur melalui environment frontend. `CORS_ORIGIN` backend harus sesuai origin frontend dan mengizinkan credentials. Gunakan hostname yang konsisten, misalnya `localhost`, agar cookie sesi bekerja.

## Halaman dan akun demo

Password awal: `CapstoneDemo123!`. Seed tidak mengganti password yang sudah diubah.

| Halaman                                      | Akses                  | Akun untuk mencoba                                                                            |
| -------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------- |
| `/student`                                   | Student                | `DUMMY-STUDENT-7`, ketua Demo Security                                                        |
| `/student/forms/1` sampai `/student/forms/6` | Student group members | Student in the project; group forms are read-only for non-leaders                          |
| `/student/statement-letter`                  | Student                | Surat memakai data kelompok yang diakses                                                      |
| `/advisor`                                   | Staff atau Super Admin | `DUMMY-STAFF-1`, Advisor semua kelompok demo                                                  |
| `/advisor/groups/:projectId`                 | Staff atau Super Admin | `DUMMY-STAFF-2` dapat membaca tetapi tidak memberi keputusan pada kelompok milik Advisor lain |
| `/admin/users`                               | Super Admin            | `DUMMY-ADMIN`                                                                                 |

Student yang belum ditempatkan dalam kelompok mendapat pesan untuk menghubungi Admin. Halaman Student dan Advisor memeriksa sesi serta role sebelum memuat data privat. API tetap memeriksa izin setiap request.

## Student forms and documents

- Dashboard menampilkan status, deadline dalam WIB, perpanjangan, penalti, dan kelengkapan setiap form. Pembukaan form mengikuti respons stage engine backend.
- Deadline dan pengumuman form mengikuti periode akademik proyek. Pengaturan periode lain tidak mengubah jadwal kelompok tersebut.
- The Student dashboard is English and responsive. Group leaders save and submit group forms; members can view them without editing or submitting.
- Members can upload or replace only their own Individual Report. The server enforces the same boundary as the UI.
- Form 1 memuat nama tim dan ringkasan proyek; semua form memiliki catatan; Form 4 memuat tautan video dan YouTube.
- Form 1 sampai 4 membutuhkan minimal satu PDF. Jumlah maksimal mengikuti pengaturan Admin (`max_pdfs_per_form`).
- Required documents come from the project's period configuration, including Form 6. A configured Form 6 can require a Group Report and one Individual Report per member.
- Typed checklists use one active file per type, or per member for Individual Reports. Replacing a file archives the previous version.
- Ukuran mengikuti konfigurasi Admin dan batas keras upload server 100 MB. Kuota total memperhitungkan seluruh PDF aktif di kelima form.
- Antarmuka upload saat ini menerima **PDF** sesuai API upload tim. Presentasi atau gambar perlu diekspor menjadi PDF. Jika Admin menonaktifkan PDF untuk suatu jenis, halaman menampilkan penjelasan.
- Viewer mengambil file melalui endpoint berizin lalu merender dengan PDF.js. Tersedia pergantian halaman, zoom, teks halaman, dan unduhan. Token tidak dimasukkan ke URL.
- Advisor dapat membaca dokumen, berkomentar, meminta revisi dengan catatan, dan menyetujui form. Staff lain mendapat akses baca dan komentar. Persetujuan form aktif terakhir menerbitkan proyek melalui stage engine.
- Advisor dapat menyertakan satu PDF, gambar, DOC/DOCX, atau TXT sampai 20 MB pada komentar form. Panel keputusan, komentar, dan revision request berada di bawah detail form dengan lebar penuh agar nyaman digunakan.
- Setelah proyek disetujui/terbit, ketua dapat mengajukan alasan perubahan dari dashboard. Advisor memutuskannya melalui halaman review.

## Menu Admin

Menu Admin Grup dan Proyek digabung di `/admin/projects`; Admin dapat membuat project-group kosong atau bersama mahasiswa dan ketuanya, lalu mengelola anggota dari aksi **Assign students** pada grup/proyek. Daftar anggota menampilkan radio untuk memilih ketua, dan Admin dapat menandai mahasiswa untuk di-unassign sebelum menyimpan. Jika ketua di-unassign sementara anggota lain tersisa, Admin wajib memilih ketua pengganti. Mahasiswa pertama yang ditambahkan ke grup tanpa ketua otomatis menjadi ketua. Grup menggunakan project dan project_members, tanpa tabel groups terpisah. Pengaturan periode dan deadline digabung di `/admin/periods`. Route lama `/admin/groups` dan `/admin/form-stages` mengarahkan ke menu penggantinya. Pengambilan PDF pada detail proyek Admin tetap memakai API berizin dan access token di memori.

## Surat pernyataan

Generator mengisi proyek, tim, anggota, ID, program studi, Advisor, dan periode dari API. Kota, tanggal, dan isi pernyataan dapat disesuaikan. PDF memiliki ruang tanda tangan serta penanda draft belum ditandatangani. Ini template draft aplikasi, bukan template resmi kampus yang telah disahkan.

PDF.js dan generator surat dimuat saat digunakan agar dependensi PDF tidak masuk ke jalur awal katalog.

## Sesi login

Access token dan identitas pengguna hanya berada di memori. Sisa `auth_token` dan `auth_user` dari versi lama dihapus dari localStorage saat aplikasi dimulai. Refresh token memakai cookie HttpOnly backend, dikirim dengan `credentials: include`, untuk memulihkan sesi setelah reload.

Request yang menerima 401 mencoba refresh satu kali. Refresh dalam satu tab digabung menjadi satu request; Web Locks menserialkan refresh lintas tab bila browser mendukungnya. BroadcastChannel menyampaikan logout ke tab lain. Refresh yang selesai terlambat tidak boleh menghidupkan sesi yang telah dibersihkan.

## Pemeriksaan

```powershell
npm test
npm run lint
npm run build
```

Pengujian frontend mencakup pemulihan sesi, request bersamaan ketika token kedaluwarsa, multipart, Blob PDF, kegagalan jaringan, token dicabut, dan logout.

Untuk backend, atur `TEST_DATABASE_URL` ke database pengujian lalu jalankan `npm test` dari direktori backend. Pengujian integrasi memakai schema terpisah. Pada Compose lokal:

```powershell
$env:TEST_DATABASE_URL = 'postgres://capstone:capstone@localhost:5433/capstone'
npm test
```

Uji browser pada schema QA terpisah mencakup kelima form hingga publikasi, revisi/pengumpulan ulang, sepuluh jenis dokumen dengan dua anggota, ganti versi, PDF dua halaman/zoom/unduh, surat, permintaan perubahan, komentar, hak akses staff, pemulihan sesi, dan logout lintas tab. Layout diperiksa pada lebar 390, 768, dan 1280 px. Pemeriksaan axe WCAG AA dijalankan pada dashboard, review, surat, dan PDF viewer desktop/HP.
