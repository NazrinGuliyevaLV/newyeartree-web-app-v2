# 🎄 NewYearTree — Yeni il selfi yolkası

Qonaqlar böyük ekrandakı QR kodu skan edir, telefonda selfi çəkir və şəkil **real vaxtda** böyük ekrandakı
yolkada dairəvi oyuncaq kimi görünür.

| Səhifə | Ünvan | Kim üçün |
|---|---|---|
| Qonaq səhifəsi | `/` | Telefonlar (QR ilə açılır) |
| Böyük ekran | `/screen.html` | Proyektora qoşulmuş noutbuk |
| Moderasiya paneli | `/admin.html` | Moderator (PIN ilə) |

Texnologiya: bir ASP.NET Core layihəsi (Minimal API + daxili SignalR), frontend isə `wwwroot`-da adi
HTML/CSS/JS. npm, build addımı və verilənlər bazası yoxdur.

---

## 1. İşə salmaq

**Tələb:** .NET 10 SDK (və ya daha yeni) və Visual Studio 2026 (və ya .NET 10 dəstəkləyən istənilən versiya).

1. `NewYearTree.sln` faylını Visual Studio ilə açın.
2. `appsettings.json`-da **`AdminPin`** dəyərini dəyişin (standart `1234`-dür, onu saxlamayın!).
3. **F5** basın. Tətbiq `http://localhost:5080` ünvanında açılır, brauzerdə moderasiya paneli görünür.

Visual Studio olmadan: layihə qovluğunda `dotnet run`.

> Kompüterdə yalnız daha yeni SDK (məs. .NET 11) varsa, layihə yenə işləyəcək (`RollForward`).
> Lazım olsa `NewYearTree.csproj`-da `<TargetFramework>net10.0</TargetFramework>` sətrini
> quraşdırılmış versiyaya (məs. `net11.0`) dəyişin.

## 2. İnternetə çıxarmaq (Cloudflare Quick Tunnel)

Qonaqların telefonları noutbuka internet üzərindən, pulsuz Cloudflare tuneli ilə qoşulur. Qeydiyyat lazım deyil.

Bir dəfə quraşdırın (PowerShell və ya cmd):

```bash
winget install --id Cloudflare.cloudflared
```

Tətbiq işləyərkən **ayrı pəncərədə** tuneli başladın:

```bash
cloudflared tunnel --url http://localhost:5080
```

Bir neçə saniyə sonra çıxışda belə bir ünvan görünəcək:

```
https://təsadüfi-sözlər.trycloudflare.com
```

Bu ünvan HTTPS-dir (Cloudflare təmin edir). Hər dəfə `cloudflared`-i yenidən başladanda **ünvan dəyişir**.

> Tuneli bağlamasanız, tətbiqi yenidən başlatmaq ünvanı dəyişmir. Yalnız `cloudflared` yenidən başlayanda yeni ünvan yaranır.

## 3. Böyük ekran

1. Proyektor noutbukunda brauzeri açın və **tunel ünvanı ilə** daxil olun:
   `https://….trycloudflare.com/screen.html`
2. Sağ yuxarıdakı **“⛶ Tam ekran”** düyməsini basın (düymə özü gizlənəcək).

⚠️ **Vacib:** ekranı `http://localhost:5080/screen.html` ilə açmayın! QR kod səhifənin öz ünvanından
yaradılır, ona görə də ekran localhost ilə açılsa, QR telefonlarda işləməyəcək (ekranda qırmızı xəbərdarlıq da görünəcək).
Tunel ünvanı dəyişibsə, ekran səhifəsini yeni ünvanla yenidən açın.

Sol aşağı küncdəki kiçik nöqtə serverlə əlaqəni göstərir: 🟢 canlı, 🟠 yenidən qoşulur, 🔴 əlaqə yoxdur.
Əlaqə kəsiləndə ekran özü yenidən qoşulur və bütün oyuncaqları yenidən yükləyir.

## 4. Moderasiya paneli

`https://….trycloudflare.com/admin.html` (və ya noutbukda `http://localhost:5080/admin.html`), PIN daxil edin.

- **Gözləyənlər** — yeni şəkillər real vaxtda gəlir: **Təsdiqlə** / **Rədd et**.
- **Təsdiqlənənlər** — yolkadakı şəkillər, **Sil** ilə yolkadan götürülür.
- **Avtomatik təsdiq** — açıq olanda şəkillər moderatorsuz dərhal yolkaya düşür (standart: bağlı).
- **Yolkanı təmizlə** — bütün şəkilləri (gözləyənlər daxil) və fayllarını silir. Tədbirdən əvvəl test şəkillərini silmək üçün istifadə edin.

Panel telefondan da işləyir, yəni moderator zalda gəzə bilər.

## 5. Yolka dolanda nə olur?

Yolkada **60 yer** var (`appsettings.json` → `TreeSlots`). Yer qalmayanda **rotasiya** işləyir:
yeni qonaq yolkada ən çox qalmış oyuncağın yerini tutur, köhnə oyuncaq yumşaq şəkildə yox olur.

Niyə kiçiltmə yox, rotasiya: oyuncaqlar kiçildikcə zalın o başından üzləri tanımaq olmur. Rotasiyada isə
ölçü həmişə eynidir və ən yeni qonaqlar həmişə görünür. Yolkadan çıxan şəkil silinmir, “Yolkada X qonaq”
sayğacında qalır və moderasiya panelində “yolkadan çıxıb” işarəsi ilə görünür.

## 6. Məlumatlar harada saxlanılır

```
data/
  ornaments.json   ← adlar, arzular, statuslar, yerlər, avtomatik təsdiq ayarı
  photos/          ← şəkil faylları (600×600 JPEG, ~50–150 KB)
```

`data` qovluğu layihə qovluğundadır. Tətbiq yenidən başlayanda hər şey bərpa olunur.
Tədbirdən sonra şəkilləri saxlamaq istəsəniz, `data` qovluğunu kopyalayın. Tam sıfırlamaq üçün
tətbiqi dayandırın və `data` qovluğunu silin.

## 7. Ayarlar (`appsettings.json`)

| Ayar | Standart | Mənası |
|---|---|---|
| `AdminPin` | `1234` | Moderasiya PIN-i. **Mütləq dəyişin.** |
| `TreeSlots` | `60` | Yolkadakı yerlərin sayı |
| `UploadLimitPerDevicePerMinute` | `5` | Bir telefondan dəqiqədə maksimum göndərmə |
| `UploadLimitPerIpPerMinute` | `60` | Bir IP-dən dəqiqədə maksimum göndərmə |
| `DataFolder` | `data` | Məlumat qovluğu |

> Ofisdə hamı eyni Wi-Fi-dadırsa, bütün telefonlar internetə **eyni IP** ilə çıxır. Ona görə də
> per-IP limiti yüksəkdir (60). Başlanğıcda çox axın olarsa, onu 120-yə qaldırın.

## 8. Tədbirdən əvvəl test siyahısı ✅

Tədbirdən bir gün əvvəl, **tədbirin keçiriləcəyi zalda və həmin Wi-Fi ilə**:

- [ ] `AdminPin` dəyişdirilib.
- [ ] Tətbiq F5 ilə işləyir, `cloudflared` tuneli başladılıb, `…trycloudflare.com` ünvanı alınıb.
- [ ] Böyük ekran tunel ünvanı ilə açılıb (QR altında qırmızı xəbərdarlıq **yoxdur**), tam ekran rejimi işləyir, proyektorda yaxşı görünür.
- [ ] **iPhone (Safari)**: QR-ı kamera ilə skan et → səhifə açılır → “Selfi çək” ön kameranı açır → önizləmə düz görünür (yan dönməyib) → göndər → uğur mesajı.
- [ ] **Android (Chrome)**: eyni addımlar. “qalereyadan seç” linkini də yoxlayın.
- [ ] Mobil internetlə (Wi-Fi olmadan) də bir telefonu yoxlayın.
- [ ] Moderasiya: şəkil panelə dərhal gəlir → Təsdiqlə → ekranda böyük şəkil, ad, arzu → yolkaya uçur və yellənir.
- [ ] Rədd et və Sil düymələri işləyir, silinən şəkil ekrandan yox olur.
- [ ] **10+ şəkil** bir neçə telefondan qısa müddətdə göndərin (avtomatik təsdiq açıq) → ekranda növbə ilə görünür, üst-üstə düşmür.
- [ ] **Bərpa testi:** tətbiqi dayandırın (Shift+F5) və yenidən başladın (F5) → ekran özü yenidən qoşulur, bütün oyuncaqlar yerində, sayğac düzgündür.
- [ ] Ekran noutbukunda internet bir anlıq kəsilsə, ekran özü yenidən qoşulur (🟢 nöqtə).
- [ ] Noutbukda yuxu rejimi / ekran qoruyucu söndürülüb, enerji kabeli qoşulub.
- [ ] Testdən sonra **“Yolkanı təmizlə”** basın və “Avtomatik təsdiq” ayarını istədiyiniz vəziyyətə gətirin.

## 9. Problemlər və həllər

| Problem | Səbəb / həll |
|---|---|
| QR altında qırmızı xəbərdarlıq | Ekran localhost ilə açılıb. Tunel ünvanı ilə açın. |
| QR skan olunur, amma səhifə açılmır | `cloudflared` dayanıb və ya yenidən başladılıb (ünvan dəyişib). Tuneli başladın, ekranı yeni ünvanla açın. |
| Telefon “Çox tez-tez göndərirsən” deyir | Limitə çatılıb, 1 dəqiqə gözləyin və ya limitləri artırın. |
| Şəkil ekrana gəlmir | Avtomatik təsdiq bağlıdırsa, moderator təsdiqləməlidir. |
| Ekranda 🔴 nöqtə | Tətbiq işləmir və ya internet yoxdur. Ekran özü hər 5–10 saniyədən bir yenidən cəhd edir. |

## Layihənin quruluşu

```
NewYearTree/
  Program.cs          ← bütün API endpoint-ləri, rate limit, SignalR qeydiyyatı
  OrnamentStore.cs    ← JSON + fayl "verilənlər bazası" (SemaphoreSlim ilə thread-safe)
  TreeHub.cs          ← SignalR hub (admin qrupu)
  appsettings.json
  wwwroot/
    index.html  css/guest.css  js/guest.js     ← qonaq səhifəsi
    screen.html css/screen.css js/screen.js    ← böyük ekran
    admin.html  css/admin.css  js/admin.js     ← moderasiya
    lib/signalr.min.js   ← @microsoft/signalr 10.0.11 (layihənin içində, CDN yoxdur)
    lib/qrcode.js        ← qrcode-generator 2.0.4 (MIT)
```

### API

| Metod | Ünvan | Qeyd |
|---|---|---|
| POST | `/api/upload` | `name`, `wish`, `photo` (multipart). Maks. 2 MB. Rate limit. |
| GET | `/api/ornaments` | Təsdiqlənmiş oyuncaqlar (`slot = null` → rotasiya ilə yolkadan çıxıb) |
| GET | `/api/photo/{id}` | Şəkil faylı |
| GET | `/api/admin/pending` | `X-Admin-Pin` başlığı tələb olunur (bütün admin çağırışlarında) |
| POST | `/api/admin/approve/{id}` | |
| POST | `/api/admin/reject/{id}` | |
| DELETE | `/api/admin/ornament/{id}` | |
| POST | `/api/admin/clear` | |
| GET/POST | `/api/admin/autoapprove` | POST body: `{ "enabled": true }` |

SignalR hub: `/hubs/tree` (yalnız WebSockets və LongPolling, çünki Quick Tunnel Server-Sent Events dəstəkləmir).
Hadisələr: `ornamentApproved`, `ornamentRemoved`, `treeCleared` (hamıya), `newPending`, `pendingRemoved`,
`autoApproveChanged` (yalnız admin).
