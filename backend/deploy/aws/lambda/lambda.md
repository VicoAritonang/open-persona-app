# Lambda `openpersona-api`: membuat dari AWS Console

Panduan membuat fungsi Lambda OpenPersona lewat web console AWS, tanpa SAM. Hasilnya sama dengan [`template.yaml`](template.yaml); pakai salah satu saja.

## Ringkasan

| | |
|---|---|
| Nama fungsi | `openpersona-api` |
| Region | `ap-southeast-1` (Singapore), sama dengan EC2 dan Neon |
| Runtime | **Amazon Linux 2023** (`provided.al2023`), "custom runtime" untuk Go |
| Arsitektur | **arm64** |
| Handler | `bootstrap` |
| Kode | `build/openpersona-lambda.zip` (dibuat oleh `./build.sh`) |
| Memori | 1024 MB |
| Ephemeral storage (`/tmp`) | 2048 MB |
| Timeout | 15 menit (900 detik) |
| Akses dari luar | Function URL, auth `NONE` (API key dan sesi dicek oleh aplikasi), mode `BUFFERED` |
| Async | retry 1 kali, umur event maksimum 1 jam |
| Izin khusus | boleh meng-invoke dirinya sendiri (`lambda:InvokeFunction`) |

## Arsitektur

```
 browser ──► Vercel (web, route handler /api/*)
                │  panggilan biasa                       │  chat playground (stream)
                ▼                                        ▼
  ┌──────────────────────────────────┐        ┌──────────────────────────────┐
  │ Lambda openpersona-api           │        │ EC2 t3.small (Caddy + systemd)│
  │ Function URL (BUFFERED)          │        │ openpersona-cloud serve      │
  │  /v1/*      serving API          │        │  SSE streaming, gRPC native  │
  │  /studio/v1 Studio API           │◄───────┤  job/training dari EC2 juga  │
  │  /mcp, Connect RPC               │ invoke │  dilempar ke Lambda          │
  │                                  │ async  └──────────────┬───────────────┘
  │  invoke diri sendiri (Event):    │                       │
  │   {"openpersona_job": "job_…"}   │                       │
  │   {"openpersona_training":"trn_…"}                       │
  └───────────────┬──────────────────┘                       │
                  └──────────────────┬───────────────────────┘
                                     ▼
              Neon Postgres (schema openpersona): pack, versi, unit,
              api_keys, jobs, usage, users, sessions, projects, sources, trainings
```

Satu fungsi melakukan dua hal:

1. **HTTP** lewat Function URL: serving API (`/v1/...`), Studio API (`/studio/v1/...`), MCP, dan Connect RPC unary. Streaming tidak bisa (Function URL `BUFFERED`), jadi streaming lewat EC2.
2. **Worker**: request yang membuat chat job atau training menyimpan baris di Neon, lalu meng-invoke fungsi ini sendiri secara async. Invocation itu menjalankan job (maks 9 menit) atau training (maks 14 menit) dan menulis hasilnya kembali ke Neon. Karena itu timeout harus 15 menit.

Pack diunduh dari Neon ke `/tmp` saat pertama dipakai dan tetap di sana selama environment Lambda hangat.

## 0. Siapkan kode

Dari laptop (folder `app/backend/deploy/aws/lambda`):

```sh
./build.sh      # -> build/bootstrap dan build/openpersona-lambda.zip
```

Zip berisi satu file `bootstrap` (biner Go arm64) yang sudah ditandai executable. Kalau membuat zip sendiri di Windows, executable bit-nya hilang dan fungsi gagal dengan `Runtime.InvalidEntrypoint` / `permission denied`; pakai `build.sh`.

## 1. IAM role untuk fungsi

IAM → **Roles** → **Create role**

1. Trusted entity: **AWS service**, use case **Lambda**.
2. Permissions: centang **`AWSLambdaBasicExecutionRole`** (log ke CloudWatch).
3. Nama role: `openpersona-api-role` → **Create role**.
4. Buka role itu → **Add permissions** → **Create inline policy** → tab **JSON**, isi (ganti `<ACCOUNT_ID>` dengan 12 digit ID akun AWS-mu, terlihat di pojok kanan atas console):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "InvokeSelfForJobsAndTrainings",
         "Effect": "Allow",
         "Action": "lambda:InvokeFunction",
         "Resource": "arn:aws:lambda:ap-southeast-1:<ACCOUNT_ID>:function:openpersona-api"
       }
     ]
   }
   ```

   Nama di ujung ARN harus persis nama fungsimu (mis. `open-persona-api` kalau memakai tanda hubung). Nama policy: `invoke-self`.

## 2. Buat fungsi

Lambda → region **Asia Pacific (Singapore)** → **Create function** → **Author from scratch**

| Isian | Nilai |
|---|---|
| Function name | `openpersona-api` |
| Runtime | **Amazon Linux 2023** (di grup "Custom runtime") |
| Architecture | **arm64** |
| Permissions → Execution role | **Use an existing role** → `openpersona-api-role` |
| Advanced settings | biarkan semua mati (Function URL dibuat di langkah 6) |

**Create function**, lalu di tab **Code** → **Upload from** → **.zip file** → pilih `build/openpersona-lambda.zip` → **Save**.

Di **Runtime settings** → **Edit**: Handler `bootstrap`.

## 3. General configuration

**Configuration** → **General configuration** → **Edit**

| Isian | Nilai | Alasan |
|---|---|---|
| Memory | `1024` MB | 1 GB memberi porsi vCPU penuh: buka pack dan retrieval lebih cepat |
| Ephemeral storage | `2048` MB | cache pack di `/tmp` (pack Saudi 11 MB, Kora 14 MB) |
| Timeout | `15` min `0` sec | training sampai 14 menit dan job chat sampai 9 menit berjalan di fungsi ini juga |

SnapStart: biarkan **None** (tidak berlaku untuk custom runtime).

## 4. Environment variables

**Configuration** → **Environment variables** → **Edit** → **Add environment variable**.

| Key | Wajib | Nilai | Catatan |
|---|---|---|---|
| `NEON_DB_URL` | ya | `postgresql://…-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require` | Sama dengan `backend/.env`. Pakai host `-pooler`. Bisa juga bernama `OPENPERSONA_REGISTRY_URL` atau `DATABASE_URL`. |
| `OPENAI_API_KEY` | ya | `sk-…` | Untuk ekstraksi training (gpt-4o-mini) dan embedding query/pack. |
| `OPENROUTER_API_KEY` | ya* | `sk-or-…` | *Wajib selama model chat `openrouter:…`. |
| `OPENPERSONA_CHAT_MODEL` | tidak | `openrouter:typesafe/jev-router` | Model yang menjawab sebagai persona. `off` mematikan chat. |
| `OPENPERSONA_EMBED_MODEL` | tidak | `openai:text-embedding-3-small` | `off` = retrieval tanpa vektor. Harus sama dengan model saat pack ditraining. |
| `OPENPERSONA_EXTRACT_MODEL` | tidak | `openai:gpt-4o-mini` | Model yang mengubah sumber jadi unit pengetahuan saat training. |
| `OPENPERSONA_STUDIO_INVITE` | sangat disarankan | sama dengan di `backend/.env` | Kode undangan untuk daftar di Lab. Kosong = siapa pun bisa daftar dan menghabiskan token training. |
| `OPENPERSONA_STUDIO_TRAININGS_PER_DAY` | tidak | `10` | Batas training per user per 24 jam. |
| `OPENPERSONA_JOB_TIMEOUT` | tidak | `9m` | Batas satu chat job async. Harus di bawah timeout fungsi. |
| `OPENPERSONA_API_KEY` | tidak | string acak panjang | Kunci operator dengan semua scope, di samping key customer di database. |
| `OPENPERSONA_CORS_ORIGINS` | tidak | `https://open-persona.vicoworks.com` | Hanya perlu kalau browser memanggil API langsung. Web lewat route handler Vercel (server-side), jadi boleh kosong. Harus persis origin, tanpa `/*`. |
| `OPENPERSONA_WORKER_FUNCTION` | tidak | **kosongkan** | Default: nama fungsi ini sendiri. Kalau diisi, harus **nama** fungsi (`open-persona-api`) atau ARN-nya, **bukan** Function URL. Nilai yang bukan nama diabaikan dengan peringatan di log. |
| `OPENPERSONA_TRAIN_CONCURRENCY` | tidak | `8` | Potongan sumber yang diekstrak paralel dalam satu training. Naikkan (mis. 12) kalau limit rate OpenAI-mu longgar dan training sering mendekati 14 menit. |
| `OPENPERSONA_PREFETCH` | tidak | kosong | `all` atau `id,id`: buka persona itu secara paralel saat init (maks 8 detik), supaya request pertama tidak menunggu unduhan pack. |
| `OPENPERSONA_DB_MAX_CONNS` | tidak | `4` | Koneksi Neon per environment. 4 cukup: satu environment melayani satu request sekaligus, query paralelnya maks 3. |
| `OPENPERSONA_REGISTRY_SCHEMA` | tidak | kosong | Default `openpersona`. |

Jangan set `AWS_REGION`, `AWS_LAMBDA_FUNCTION_NAME`, dan variabel `AWS_*` lain: Lambda yang mengisinya.

Nilai env Lambda dienkripsi saat disimpan (KMS default), tapi siapa pun dengan akses console bisa melihatnya. Langkah pengamanan berikutnya: pindahkan `NEON_DB_URL` dan API key ke Secrets Manager.

## 5. Asynchronous invocation

**Configuration** → **Asynchronous invocation** → **Edit**

| Isian | Nilai | Alasan |
|---|---|---|
| Maximum age of event | `1` h `0` min | job yang tidak terambil dalam 1 jam dibuang |
| Retry attempts | `1` | satu kali ulang kalau hasil gagal dicatat. Klaim job/training atomic di database, jadi retry tidak menjalankannya dua kali. |
| Dead-letter queue | none | kegagalan sudah tercatat di tabel `jobs`/`trainings` |

## 6. Function URL

**Configuration** → **Function URL** → **Create function URL**

| Isian | Nilai |
|---|---|
| Auth type | **NONE** (aplikasi mengecek API key `opk_…` dan sesi `ops_…`) |
| Invoke mode (Additional settings) | **BUFFERED** |
| Configure CORS | **jangan dicentang**. CORS dari Function URL menimpa header aplikasi. |

Simpan URL-nya, bentuknya `https://<id>.lambda-url.ap-southeast-1.on.aws/`. Itu `OPENPERSONA_API_URL` (tanpa `/` di akhir).

Dengan auth `NONE`, console menambahkan resource policy `FunctionURLAllowPublicAccess`. Itu memang dibutuhkan.

## 7. Concurrency (opsional)

**Configuration** → **Concurrency** → **Edit** → **Reserve concurrency** = `20` membatasi biaya dan jumlah koneksi ke Neon (tiap environment membuka maks 4 koneksi, jadi maks 80 ke pooler Neon). Lewati langkah ini kalau console menolak karena kuota concurrency akun masih 10 (akun baru); minta kenaikan kuota di Service Quotas dulu.

## 8. Uji

```sh
URL=https://<id>.lambda-url.ap-southeast-1.on.aws

curl $URL/health                    # tanpa API key: versi, region, uptime, cold start, model, dan latensi Neon
curl $URL/healthz                   # {"status":"ok"}  (hanya "proses hidup")
curl $URL/studio/v1/me              # {"error":"sign in first","code":"unauthenticated"}  -> 401, benar
curl -H "Authorization: Bearer $OPENPERSONA_API_KEY" $URL/v1/personas
```

Uji worker dari console: tab **Test** → event baru, JSON:

```json
{"openpersona_training": "trn_000000000000000000000000"}
```

Hasil yang benar: `null`, tanpa error. Training dengan ID itu tidak ada, jadi tidak ada yang diklaim. Kalau error-nya soal database, cek `NEON_DB_URL`.

Dari web: halaman `/status` di Lab menampilkan `/health` Lambda dan EC2 berdampingan dan memperbaruinya tiap 15 detik. `/health` di-cache 5 detik dan permintaan serentak berbagi satu ping, jadi aman dipakai monitor (mis. UptimeRobot) tanpa API key.

Uji ujung ke ujung: daftar di Lab, tambahkan satu sumber, klik **Start training**. Di CloudWatch → Log groups → `/aws/lambda/openpersona-api` akan terlihat dua invocation: request HTTP-nya, lalu invocation async yang menjalankan training.

## 9. Sambungkan EC2 dan Vercel

**EC2 (supaya job dan training dari EC2 juga jalan di Lambda):**

1. IAM → Roles → Create role → trusted entity **AWS service**, use case **EC2** → permission **`AmazonSSMManagedInstanceCore`** → nama `openpersona-ec2-role`.
2. Inline policy di role itu (JSON sama dengan langkah 1.4, nama `invoke-openpersona-api`).
3. EC2 → Instances → instance-nya → **Actions** → **Security** → **Modify IAM role** → `openpersona-ec2-role` → **Update IAM role**.
4. Di instance, tambahkan ke `/etc/openpersona/openpersona.env`:
   ```
   OPENPERSONA_WORKER_FUNCTION=openpersona-api
   AWS_REGION=ap-southeast-1
   ```
   lalu `sudo systemctl restart openpersona`.

**Vercel (project web):**

| Variable | Nilai |
|---|---|
| `OPENPERSONA_API_URL` | Function URL (tanpa `/` di akhir) |
| `OPENPERSONA_STREAM_URL` | `https://stream.open-persona.vicoworks.com` |
| `NEXT_PUBLIC_OPENPERSONA_API_URL` | Function URL, atau domain API publikmu |
| `NEXT_PUBLIC_OPENPERSONA_STREAM_URL` | sama dengan `OPENPERSONA_STREAM_URL` |

Redeploy Vercel setelah mengubah env.

## 10. Update kode

```sh
./build.sh
```

Lalu Lambda → `openpersona-api` → **Code** → **Upload from** → **.zip file** → `build/openpersona-lambda.zip`. Environment yang sedang hangat diganti otomatis. Kalau versi baru membawa migrasi database (lihat `backend/CHANGELOG.md`), jalankan dulu `sudo opctl registry migrate` di EC2.

## Kalau ada masalah

| Gejala | Penyebab biasa |
|---|---|
| `Runtime.InvalidEntrypoint`, `exec format error` | arsitektur fungsi bukan arm64, atau zip tanpa executable bit (pakai `build.sh`) |
| `init: registry: no database URL` | `NEON_DB_URL` belum diisi |
| `init: registry: connect: …` | URL Neon salah, atau compute Neon sedang bangun (coba lagi; timeout koneksi 30 detik) |
| Training langsung "could not start the training: … ValidationException … lambda-url" | `OPENPERSONA_WORKER_FUNCTION` berisi Function URL; kosongkan (atau upload zip terbaru, yang mengabaikannya) |
| Training langsung "could not start the training: AccessDeniedException … no identity-based policy allows" | inline policy `invoke-self` belum ada di role yang **benar-benar dipakai** fungsi (lihat Configuration → Permissions; kalau fungsi dibuat dengan "Create a new role", console membuat role baru seperti `open-persona-api-role-xxxx`), atau `Resource`-nya bukan ARN fungsi (Function URL tidak berlaku) |
| Training berhenti di tengah lalu "stopped responding" | timeout fungsi kurang dari 15 menit, atau materinya terlalu besar untuk 14 menit |
| Chat `"stream": true` dijawab `unimplemented` | memang begitu di Lambda: streaming lewat EC2 |
| `403 Forbidden` dari Function URL | resource policy publik terhapus; buat ulang Function URL dengan auth `NONE` |
| `/health` menjawab 503, `"database": {"status": "down"}` | Neon tidak menjawab dalam 3 detik: URL salah, kuota Neon habis, atau compute sedang bangun |
| Request pertama sebuah persona lambat (10–15 detik) | cold start: pack diunduh dari Neon ke `/tmp`; request berikutnya cepat |
