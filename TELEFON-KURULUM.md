# Telefonla canlı yayın — Düğün Halayı kurulumu

Bu oyun, TikTok’un **telefon ekran paylaşımı / oyun** canlı yayınında çalışmak üzere tasarlandı. Bilgisayara veya OBS’e ihtiyacınız yok. Oyunu telefonda tarayıcıda açıp ekranı paylaşırsınız; izleyicilerin yorum ve hediyeleri halayda görünür.

Yayın yazılımı bir sunucuya ihtiyaç duyar (TikTok sohbetini okumak için). Ücretsiz olarak **Render** kullanılabilir.

> Bu proje TikTok hesabı şifresi istemez. Yalnızca kullanıcı adınız yeterlidir.

---

## 1. Render’a ücretsiz kurulum

Render ücretsiz web servisi, bir süre işlem olmayınca uykuya dalar. Yayına çıkmadan önce oyunun adresini açıp **Bağlanıyor…** yazısının geçmesini bekleyin (ilk açılış 30–60 saniye sürebilir).

### A) GitHub hesabınız varsa (önerilen)

1. [nodejs.org](https://nodejs.org) gerekmez; dosyaları GitHub’a yüklemeniz yeterlidir.
2. [github.com](https://github.com) üzerinde yeni bir **public** veya **private** depo oluşturun (ör. `tiktok-halay`).
3. Bu klasörün içindeki dosyaları depoya yükleyin (`node_modules` klasörünü yüklemeyin).
4. [render.com](https://render.com) hesabı açın ve GitHub’ı bağlayın.
5. **New +** → **Web Service** → deponuzu seçin.
6. Ayarlar:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance type:** Free
7. **Environment** (ortam değişkenleri) ekleyin:
   - `TIKTOK_USERNAME` = varsayılan olarak `user2942837705293`. Gerekirse kendi adınızı yazın; adresteki `?u=` bunu geçersiz kılar.
   - `ADMIN_KEY` = prova paneli için gizli bir anahtar (ör. uzun bir parola). Bunu kimseyle paylaşmayın.
   - `SIGN_API_KEY` = **gerekli.** Render gibi bulut sunuculardan TikTok'a anonim bağlantı engelleniyor. Ücretsiz anahtar alın:
     1. https://www.eulerstream.com/register adresinden ücretsiz hesap açın.
     2. Dashboard'da yeni bir API anahtarı oluşturun ve hemen kopyalayın (bir kez gösterilir).
     3. Render → servis → **Environment** → `SIGN_API_KEY` değerine yapıştırın → **Save Changes**.
   - Sunucunun durumu ve son hata mesajı `/health` adresinde görünür.
8. **Deploy** deyin. Birkaç dakika içinde yeşil “Live” yazısını görün. Adres şöyle olur:  
   `https://tiktok-halay-xxxx.onrender.com`

Depoda `render.yaml` dosyası vardır. Render Blueprint ile de aynı ayarlar uygulanabilir.

### B) Genel bir depodan dağıtım

Render, bağlı bir GitHub deposundan dağıtımı destekler. Dosyaları bir depoya koyduktan sonra **Deploy from Git repository** ile bu depoyu seçin. Public bir kopyanız varsa, Render’da o depo URL’sini kullanabilirsiniz. Kendi `ADMIN_KEY` değerinizi mutlaka siz atayın; başkasının anahtarını kullanmayın.

---

## 2. Oyunu telefonda açın

1. Telefon tarayıcısında şu adresi açın (kullanıcı adınızı yazın):

   `https://<uygulama-adiniz>.onrender.com/?u=user2942837705293`

   Örnek: `https://tiktok-halay-xxxx.onrender.com/?u=user2942837705293`

2. İlk seferde **Bağlanıyor…** ekranı görünebilir (sunucu uyanıyordur). Köy meydanı ve gelin-damat görünene kadar bekleyin.
3. Üstte sarı/kırmızı durum yazısı:
   - **Yayın bekleniyor** — henüz canlı değilsiniz, sorun değil. Canlıya geçince oyun kendisi bağlanır.
   - **Canlı** — sohbet ve hediyeler geliyordur; yazı kısa süre sonra gizlenir.
4. **Tam ekran** düğmesine dokunun (iPhone’da tarayıcı tam ekranı sınırlı olabilir; aşağıda “Ana ekrana ekle” önerisine bakın).
5. Telefonun otomatik kilitlenmesini kapatın veya süreyi “Hiçbir zaman” yapın. Oyun mümkünse ekranı açık tutar (Wake Lock); iPhone’da bu her zaman çalışmayabilir.
6. Yayına geçmeden bir kez ekrana dokunursanız kısa davul sesleri de açılır (isteğe bağlı, düğmeden kapatılabilir).

### Ana ekrana eklemek (adres çubuğunu gizlemek)

- **Android (Chrome):** menü → **Ana ekrana ekle** / **Uygulama yükle**.
- **iPhone (Safari):** Paylaş → **Ana Ekrana Ekle**.

Kısayolu, adresi `?u=` ile açtıktan sonra ekleyin. Böylece bir sonraki yayında tek dokunuşla oyun açılır.

---

## 3. TikTok’ta ekran paylaşımıyla canlı yayın

Adımlar TikTok sürümüne göre biraz değişebilir; genel akış şöyledir:

1. Önce oyunu tarayıcıda **açık ve tam ekran** bırakın.
2. TikTok uygulamasını açın, **Canlı** (LIVE) başlatın.
3. Yayın türü olarak **Oyun** / **Ekran paylaşımı** / **Share screen** seçin (bölgenize göre adı değişir).
4. Paylaşılacak ekran olarak **tarayıcıyı** (Chrome / Safari) seçin.
5. İzinleri onaylayın ve yayını başlatın. Kameranız küçük bir baloncuk olarak görünebilir; bu normaldir.
6. Oyuna geri dönün ve sayfayı ön planda tutun. Başka uygulamaya geçmeyin, telefonu kilitlemeyin.

Yayına oyunu açtıktan **sonra** da geçebilirsiniz. Oyun yayını bulamayınca yeniden dener; bağlanınca yorumlar ve hediyeler işlenir.

### Pratik ipuçları

- Telefonu şarja takın, parlaklığı sabitleyin, bildirimleri sessize alın.
- Veriyi değil Wi-Fi’yi kullanın; ekran paylaşımı çok veri yer.
- TikTok, tarayıcı sesini her zaman almayabilir. Sesler isteğe bağlıdır, kapatabilirsiniz.
- Yayın bittikten sonra Render ücretsiz servisi bir süre sonra tekrar uykuya dalar. Bir sonraki yayın öncesi adresi yine erkenden açın.
- iPhone’da adres çubuğu durursa “Ana ekrana ekle” daha temiz bir görünüm verir.

---

## 4. Prova (yayına çıkmadan deneme)

Telefonunuzdan:

`https://<uygulama>.onrender.com/prova?key=ADMIN_KEY`

veya oyun sayfasını `?u=adiniz&key=ADMIN_KEY` ile açıp sağ alttaki **Prova** düğmesini kullanın.

Buradan sahte yorum, Gül, Halaybaşı, Gelin/Damat, para saç, havai fişek ve spot ışığını deneyebilirsiniz. İkinci bir telefon veya tablet daha rahat olur: birinde oyun (ekran paylaşımı), diğerinde prova paneli.

`ADMIN_KEY` değerini URL’de paylaşmayın, yayında görünür bir yere yazmayın.

---

## 5. Hediye kurallarını değiştirmek

`config.json` dosyasındaki `gifts` bölümünü düzenleyin. Her eylem için:

- `names`: TikTok’taki hediye adları (Türkçe veya İngilizce, büyük/küçük harf önemli değil)
- `minCoins`: ad eşleşmezse bu jeton eşiği kullanılır

Gelin ve damat rolleri, **daha yüksek jetonlu** bir hediye gelmedikçe el değiştirmez.

Değişiklikten sonra Render’da yeni bir dağıtım yapın (GitHub’a gönderin).

`joinMode` seçenekleri:

- `comment` — yorum yazan halaya katılır (varsayılan)
- `enter` — yayına giren katılır
- `gift-only` — yalnızca hediye (Gül dahil) ile katılım

`maxDancers` ile halaydaki en fazla kişi sayısını sınırlayın.

---

## 6. Sık karşılaşılan durumlar

**Sayfa uzun süre “Bağlanıyor…” diyor.**  
Render uyanıyordur. 1–2 dakika bekleyin, yenileyin. Servisin Render panelinde “Live” olduğundan emin olun.

**Köy meydanı görünüyor ama yorum gelmiyor.**  
Üstteki durumda “Yayın bekleniyor” yazıyorsa henüz canlı değilsiniz veya kullanıcı adı yanlıştır. Adresi `?u=` ile kontrol edin. Canlı olduktan sonra 15 saniye içinde bağlanması gerekir.

**Bir süre sonra durdu.**  
Ücretsiz paket uykuya dalmış veya TikTok protokolü değişmiş olabilir. Sayfayı yenileyin. Sorun sürerse `tiktok-live-connector` paketini güncelleyin (`npm update tiktok-live-connector`) ve yeniden dağıtın. Yoğun kullanımda `SIGN_API_KEY` gerekebilir.

**Yeşil fon.**  
Sağ alttaki **Fon** düğmesi arka planı yeşil yapar (anahtarlama / chroma key). Telefon ekran paylaşımında genellikle renkli köy meydanını kullanın.
