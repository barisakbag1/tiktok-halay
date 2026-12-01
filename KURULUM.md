# Kurulum (bilgisayar / yerel sunucu)

Telefonla yayın için asıl kılavuz **TELEFON-KURULUM.md** dosyasındadır (Render + ekran paylaşımı). Bu sayfa, oyunu kendi bilgisayarınızda çalıştırmak veya TikTok LIVE Studio / OBS’e eklemek isteyenler içindir.

## Gereksinimler

- Windows, macOS veya Linux
- [Node.js 20 LTS veya daha yeni](https://nodejs.org) (kurulumda “Add to PATH” işaretli olsun)
- TikTok şifresi **gerekmez**, yalnızca yayıncı kullanıcı adı

## Windows’ta hızlı kurulum

1. Node.js LTS’i kurun, bilgisayarı gerekirse yeniden başlatın.
2. Bu klasörde `KUR.bat` dosyasına çift tıklayın (`npm install` çalışır).
3. `BASLAT.bat` dosyasına çift tıklayın. Sunucu açılır, tarayıcıda oyun ve prova paneli gelir.
4. `config.json` içinde `username` alanına TikTok kullanıcı adınızı yazın, veya adresi şöyle açın:  
   `http://localhost:3456/?u=user2942837705293`

Varsayılan prova anahtarı `prova` şeklindedir (`config.json` → `adminKey` veya ortam değişkeni `ADMIN_KEY`). İnternete açacaksanız mutlaka değiştirin.

## Elle başlatma (macOS / Linux / Windows)

```bash
cd tiktok-halay
npm install
npm start
```

Oyun: `http://localhost:3456/`  
Prova: `http://localhost:3456/prova?key=prova`

## TikTok LIVE Studio / OBS’e eklemek

1. Sunucuyu açık tutun.
2. Tarayıcıda `http://localhost:3456/?u=user2942837705293` adresini açın, **Tam ekran** deyin.
3. **OBS** veya **LIVE Studio** içinde kaynak olarak **Pencere yakalama** (oyun açık olan tarayıcı) veya **Tarayıcı kaynağı** ekleyin.
4. Boyut için dikey 1080×1920 veya telefon oranı (ör. 1080×1920 / 9:16) kullanın. Yatay ekranda da çalışır.
5. İsterseniz oyundaki **Fon** düğmesiyle yeşil arka planı açıp chroma key uygulayın.

Aynı ağa bağlı telefonunuzdan `http://BILGISAYAR-IP:3456/?u=user2942837705293` ile de açabilirsiniz (güvenlik duvarında 3456 portuna izin verin). Bu adresi tiktok’ta ekran paylaşımı için de kullanabilirsiniz; bilgisayar kapalıysa oyun durur.

## Ayarlar (`config.json`)

| Alan | Anlamı |
| --- | --- |
| `username` | TikTok kullanıcı adı (`@` yok). `?u=` ve `TIKTOK_USERNAME` bunu ezer. |
| `port` | Yerel port. Render’da `PORT` ortam değişkeni kullanılır. |
| `adminKey` | Prova paneli anahtarı (`ADMIN_KEY` ortam değişkeni önceliklidir). |
| `joinMode` | `comment`, `enter` veya `gift-only` |
| `maxDancers` | Halaydaki en fazla dansçı |
| `greenScreen` | Açılışta yeşil fon |
| `sounds` | Kısa davul / efekt sesleri |
| `keyifBarGoal` | Keyif çubuğunu doldurup havai fişek yakmak için gereken beğeni |
| `retryMs` | Yayın yokken yeniden deneme aralığı (ms) |
| `gifts` | Hediye adı ve jeton eşiğine göre eylemler |

Hediye eşlemesi hem **isme** hem **jeton eşiğine** bakar. İsim eşleşmezse, jetonu yeten en yüksek eylem uygulanır. Gelin / damat, mevcut teklifi aşmayan hediyeyle değişmez.

Dosyayı kaydettiğinizde sunucu ayarı yeniden yüklemeyi dener; olmazsa sunucuyu yeniden başlatın.

## Ortam değişkenleri

- `PORT` — dinlenecek port (Render bunu kendisi verir)
- `TIKTOK_USERNAME` — varsayılan yayıncı
- `ADMIN_KEY` — prova koruması
- `SIGN_API_KEY` — Euler Stream imza anahtarı (https://www.eulerstream.com/register, ücretsiz). Bulut sunucularda gerekli.

## Sınırlamalar

`tiktok-live-connector` resmi olmayan bir kütüphanedir. TikTok protokolü değişirse bağlantı bozulabilir; paketi güncellemek veya bir imza API anahtarı eklemek gerekebilir. Ücretsiz imza servisinin kotası vardır. Bu araç şifre veya oturum çerezi istemez ve yayıncı hesabına giriş yapmaz.

## Arka plan görselleri

`public/assets/` altındaki gece köy meydanı görselleri bu oyun için üretilmiş özgün çalışmadır (üçüncü taraf fotoğraf lisansı yoktur). Yeşil fon düğmesi açıkken arka plan gösterilmez.
