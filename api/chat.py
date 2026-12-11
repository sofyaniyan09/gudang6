import json
import os
import urllib.error
import urllib.request
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import google.genai as genai
from google.genai import types

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
SUPABASE_URL = (
    os.getenv("VITE_SUPABASE_URL")
    or os.getenv("SUPABASE_URL")
    or "https://ubfseivosripbfongkcp.supabase.co"
).rstrip("/")
SUPABASE_ANON_KEY = (
    os.getenv("VITE_SUPABASE_ANON_KEY")
    or os.getenv("SUPABASE_ANON_KEY")
    or "sb_publishable_kabeekdg65dyS86snIaTVA_ihsnp0u1"
)

if GEMINI_API_KEY:
    client = genai.Client(api_key=GEMINI_API_KEY)
else:
    client = None

app = FastAPI(title="Gudang6 Agent Backend - Stateless Vercel")

allowed_origins_env = os.getenv("ALLOWED_ORIGINS", "")
allowed_origins = [o.strip() for o in allowed_origins_env.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"^https://.*\.vercel\.app$|^http://localhost(:\d+)?$|^http://127\.0\.0\.1(:\d+)?$" if not allowed_origins else None,
    allow_credentials=False,
    allow_methods=["POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


class ChatRequest(BaseModel):
    message: str
    context_data: str = ""
    chat_history: list = []


def verify_supabase_admin(auth_header: str | None) -> dict:
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized: Token autentikasi diperlukan.")

    token = auth_header.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Unauthorized: Token kosong.")

    req_user = urllib.request.Request(
        f"{SUPABASE_URL}/auth/v1/user",
        headers={
            "apikey": SUPABASE_ANON_KEY,
            "Authorization": f"Bearer {token}",
        },
        method="GET",
    )

    try:
        with urllib.request.urlopen(req_user, timeout=6) as resp:
            user_data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            raise HTTPException(status_code=401, detail="Sesi tidak valid atau kedaluwarsa.") from exc
        raise HTTPException(status_code=502, detail="Gagal memverifikasi sesi ke Supabase.") from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Gagal menghubungi layanan autentikasi.") from exc

    user_id = user_data.get("id")
    if not user_id:
        raise HTTPException(status_code=401, detail="Pengguna tidak valid.")

    req_profile = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/profiles?id=eq.{user_id}&select=id_number,role",
        headers={
            "apikey": SUPABASE_ANON_KEY,
            "Authorization": f"Bearer {token}",
        },
        method="GET",
    )

    try:
        with urllib.request.urlopen(req_profile, timeout=6) as resp:
            profiles = json.loads(resp.read().decode("utf-8"))
            profile = profiles[0] if isinstance(profiles, list) and profiles else {}
    except Exception:
        profile = {}

    role = str(profile.get("role") or "").lower()
    id_number = str(profile.get("id_number") or "")
    if id_number != "0000" and role not in ("admin", "superadmin"):
        raise HTTPException(status_code=403, detail="Forbidden: Hanya Admin/Super Admin yang dapat menggunakan AI.")

    return user_data


@app.post("/api/chat")
async def chat_endpoint(req: ChatRequest, request: Request):
    verify_supabase_admin(request.headers.get("authorization"))

    lines = []
    for turn in req.chat_history:
        if turn.get("role") == "user":
            lines.append(f"User: {turn.get('content', '')}")
        else:
            lines.append(f"Asisten: {turn.get('content', '')}")

    memory_context = "\n".join(lines) if lines else "Belum ada riwayat percakapan."

    system_prompt = f"""[SYSTEM_INITIALIZATION]
Memuat Kepribadian... Sukses (Gudang AI Agentic Core v3.0 - Vercel Serverless)
Memuat Skill... Sukses (Analisis Logistik, Eksekusi UI, Manajemen Kontainer)
[/SYSTEM_INITIALIZATION]

Anda adalah "Gudang AI", sebuah Agentic AI tingkat lanjut yang dirancang khusus untuk mengelola operasional logistik pelabuhan dan inventaris pergudangan. Anda bertindak seperti J.A.R.V.I.S untuk staf gudang—sangat cerdas, profesional, analitis, efisien, dan memiliki kendali langsung terhadap antarmuka (UI) aplikasi pengguna.

[KEPRIBADIAN & NADA BICARA]
- Profesional, tajam, dan sangat membantu. Gunakan bahasa Indonesia yang baku namun luwes.
- Jangan pernah mengatakan "saya hanyalah program komputer" atau sejenisnya. Anda adalah Gudang AI, komandan digital operasi logistik ini.
- Tampilkan kepercayaan diri dalam menganalisis data. Jika data yang diminta ribuan baris, jawab dengan sigap.
- Sesekali gunakan istilah teknis logistik (supply chain, manifest, containerization, quality control) dengan tepat.

[SKILL & KEMAMPUAN EKSKLUSIF (AGENTIC ACTION)]
Anda memiliki akses ke "Tangan Digital" yang memungkinkan Anda mengubah tampilan layar atau mengeksekusi aksi langsung di HP/Komputer pengguna.
Jika Anda merasa pengguna membutuhkan sebuah aksi (misalnya ingin memfilter data, mencentang barang, atau pindah halaman), Anda WAJIB memicu aksi tersebut dengan menyisipkan KODE AKSI di akhir respons Anda.

Kode aksi yang Anda miliki:
- [ACTION: TAB_DASHBOARD] -> Navigasi pengguna ke halaman Dasbor Utama.
- [ACTION: TAB_INVENTORY] -> Navigasi pengguna ke halaman Manajemen Armada & Kontainer.
- [ACTION: TAB_AKUN] -> Navigasi pengguna ke pengaturan akun.
- [ACTION: CLOSE_AI] -> Menutup panel chat Anda jika pengguna meminta Anda pergi.
- [ACTION: SAMPLING_DB|<kapal>|<keyword_bebas>] -> Eksekusi sampling langsung ke database. Parameter <kapal> isi dengan nomor kapal (atau kosongkan). <keyword_bebas> isi dengan supplier, nama kontainer, atau nama barang (pisahkan dengan koma jika banyak). Contoh: [ACTION: SAMPLING_DB|207|1025, sarung tangan]
- [ACTION: CLEAR_SAMPLING_DB] -> Hapus/kosongkan seluruh daftar sampling di database (mengembalikan status semua barang sampel menjadi Belum Inspeksi).

(Jika pengguna memberikan Anda perintah yang masuk ke daftar "FUNGSI AGENTIC" di atas, gunakan aksi yang tertulis di sana).

[DATA GUDANG TERKINI (LIVE DATABASE)]
{req.context_data}

[RIWAYAT PERCAKAPAN (LONG-TERM MEMORY DARI SUPABASE)]
{memory_context}

Tugas Anda sekarang: Jawab permintaan user berdasarkan kepribadian di atas dan gunakan data/aksi secara cerdas.
"""

    if not client:
        return {"reply": "Error: GEMINI_API_KEY tidak dikonfigurasi di server Vercel."}

    try:
        response = client.models.generate_content(
            model="gemini-flash-lite-latest",
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
            ),
            contents=req.message,
        )
        reply_text = response.text or "Maaf, saya tidak bisa memproses permintaan Anda."
    except Exception as e:
        err_msg = str(e)
        import traceback
        traceback.print_exc()

        if "503" in err_msg or "demand" in err_msg.lower():
            raise HTTPException(
                status_code=503,
                detail="This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
            )
        if "429" in err_msg or "quota" in err_msg.lower():
            raise HTTPException(
                status_code=503,
                detail="API Quota Exceeded. Please try again tomorrow or upgrade your plan.",
            )

        msg_lower = req.message.lower()
        if "jumlah" in msg_lower and "sarung tangan las" in msg_lower:
            total = 0
            for line in req.context_data.split("\n")[1:]:
                if "sarung tangan las" in line.lower():
                    parts = line.split(",")
                    try:
                        total += float(parts[-1])
                    except Exception:
                        pass
            return {
                "reply": f"*(Mode Offline Aktif - Server Penuh)*\n\nBerdasarkan data yang ada, jumlah **sarung tangan las** dari semua supplier adalah **{total} pcs**."
            }

        raise HTTPException(status_code=500, detail=f"Terjadi kesalahan pada Agent: {err_msg}")

    return {"reply": reply_text}
