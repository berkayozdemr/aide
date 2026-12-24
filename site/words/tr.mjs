// The words of the page at ki-ide.com/tr/. The names are those of en.mjs.
// AIDE's own words are the same as in the app.
export default {
  lang: 'tr',
  title: 'Mac için AIDE',
  description: 'Yapay zekânı kod yazarken izle, her adımı anla. AIDE, Claude Code’un yanında çalışan bir Mac uygulaması. Her değişikliği yapılmadan önce gösterir, ne yaptığını ve nedenini anlatır.',
  share: {
    title: 'AIDE: Yapay zekânı kod yazarken izle ve ne yaptığını anla',
    description: 'Claude Code’un yanında çalışan bir Mac uygulaması. Her değişikliği yapılmadan önce gösterir, ne yaptığını ve nedenini anlatır.',
    alt: 'Küçük piksel büyücü Hex, AIDE’de koddaki bir değişikliği anlatıyor',
  },
  nav: { label: 'Bu sayfada', control: 'Neler yapar', you: 'Kimler için', setup: 'Kurulum', code: 'Açık kaynak', languages: 'Dil' },
  headline: 'Yapay zekânı kod yazarken izle. Her adımı anla.',
  lead: 'AIDE, Claude Code senin için kod yazarken onun yanında çalışan bir Mac uygulaması. Her değişikliği yapılmadan önce sana gösterir. Küçük büyücü Hex, değişikliğin ne yaptığını ve nedenini anlatır. Sonra İleri’ye basarsın.',
  get: 'Mac için indir',
  fine: 'Sürüm {{version}}, henüz işin başında. {{size}} MB. Apple çipli Mac’ler için (M1 veya sonrası). AIDE’nin kendisi şimdilik İngilizce, Türkçesi yolda. Mac’in ilk seferde uygulamayı engeller. <a href="#setup">Nasıl izin vereceğine buradan bak</a>.',
  elsewhere: 'Şu an Mac’te değilsin.',
  send: 'Linki kendine gönder',
  demo: {
    label: 'Denemen için AIDE’nin küçük bir kopyası',
    code: 'Bir alışveriş sepetinin kodu, yeni satırlar sarıyla işaretli',
    prompt: 'Sepete toplam tutar ve indirim ekle',
    waiting: 'AIDE’de seni bekliyor',
    done: ['total() eklendi', 'discounted() eklendi'],
    notYet: 'Henüz dosyada değil',
    inFile: 'Dosyada',
    count: '{line} / {all}',
    goOn: 'Devam et',
    next: 'İleri',
    again: 'Baştan başla',
    copied: 'Link kopyalandı',
    steps: [
      [
        ['Adım 1', 'Bu, sepetteki tüm ürünlerin fiyatını toplayıp toplam tutarı hesaplıyor.'],
        ['Neden', 'Çünkü ödeme sayfasında tek bir tutar görünmeli.'],
        ['reduce ne yapar?', 'Bir listeyi baştan sona gezer ve tek bir değere dönüştürür. Burada ürün listesi tek bir fiyata dönüşüyor.'],
      ],
      [
        ['Adım 2', 'Bu, toplam tutara yüzdelik indirim uygulamayı sağlıyor.'],
        ['Neden', 'Çünkü sen indirim istedin.'],
        ['Şunu kontrol et', 'Sonuç yuvarlanmıyor: 9,99’a %10 indirim uygulanınca 8,991 çıkıyor. İsteğinde nasıl yuvarlanacağı yazmıyor.'],
      ],
    ],
    end: ['Bitti', 'İki değişiklik, ikisini de gördün. Şimdi kendi projende dene.'],
  },
  control: {
    title: 'Vibe coding, ama kontrol sende',
    intro: 'Claude Code’a şimdiki gibi yazmaya devam edersin. AIDE gelen cevabı küçük adımlara böler ve her adım seni bekler.',
    check: ['Neye bir daha bakman gerektiğini gör', 'Sarı “Şunu kontrol et” notu tahminleri, riskleri ve isteğinde olmayan şeyleri gösterir. Yapay zekâyı takip ettiğini seçersen açık gelir, diğer seçeneklerde de açabilirsin. Notu kodu yazan yapay zekânın kendisi yazar, bu yüzden her şeyi yakalayamaz.'],
    ask: ['Aklına takılanı sor', 'Bir adımda kodun istediğin yerini seç ve sor. Cevabı, Claude Code’daki konuşmanın bir kopyası verir. Bu kopya dosyaları yalnızca okuyabilir. Soru sormak kodu asla değiştirmez.'],
    forward: ['Bildiğin yeri hızlı geç', 'Yeterince gördün mü? Tek bir adımın ya da bütün isteğin beklemeden ilerlemesine izin ver. Claude Code bir komut çalıştırmadan önce yine de sana sorabilir.'],
    watch: ['Ya da arkana yaslan', 'Geri sayımı aç. Okumana yetecek kadar süre geçince her değişiklik kendiliğinden ilerler. “Şunu kontrol et” notu yine seni bekler, Claude Code’un izin istediği komutlar da.'],
  },
  you: {
    title: 'Her değişiklik sana göre anlatılır',
    intro: 'Açıklamaları kimin okuyacağını AIDE’ye söyle. Bunu her proje için ayrı seçebilir, istediğin zaman değiştirebilirsin.',
    why: 'Neden',
    beginner: {
      name: 'Kodlamaya yeni başlıyorum',
      what: 'Bu, toplam tutara yüzdelik indirim uygulamayı sağlıyor.',
      why: 'Çünkü indirim kodu fiyatı düşürmeli.',
      lesson: ['Parametre nedir?', '<code>percent</code>, her seferinde doldurduğun bir boşluk. <code>discounted(10)</code> yazınca fiyat %10 düşer.'],
    },
    coder: {
      what: 'Bu, toplam tutara yüzdelik indirim uygulayan <code>discounted()</code> fonksiyonunu ekliyor.',
      why: 'Çünkü ödemede indirim kodları geçerli olmalı.',
    },
    tech: {
      name: 'Kod yazıyorum, yeni bir teknoloji öğreniyorum',
      lesson: ['Tiplerin Python’dan farkı', '<code>percent: number</code> bir type hint gibi görünür. Ama TypeScript bunu kod çalışmadan önce denetler. Bu yüzden <code>discounted("10")</code> hata verir.'],
    },
    reviewer: {
      name: 'Kod yazıyorum, yapay zekâyı takip ediyorum',
      check: ['Şunu kontrol et', 'Yüzdenin 100’ü geçmesini engelleyen bir şey yok, geçerse fiyat eksiye düşer. İsteğinde bir sınır yazmıyor.'],
    },
  },
  real: {
    alt: 'Küçük bir mağaza projesiyle AIDE, İngilizce. Ekranda index.html adlı yeni bir sayfa var. Yanındaki kart sayfanın ne işe yaradığını, neden gerektiğini ve HTML’nin ne olduğunu anlatıyor; altında sonraki adım için bir düğme var.',
    caption: 'Bu, AIDE’nin kendisi, şimdilik İngilizce. Ekranda, kodlamaya yeni başlayan birinin ilk web sayfası var. AIDE her büyüklükteki projeyi açar ve Mac’inin açık veya koyu görünümüne uyar.',
  },
  setup: {
    title: 'Kurulum',
    install: ['AIDE’yi Uygulamalar klasörüne koy', '<a href="{{root}}{{download}}" download>Zip dosyasını indir</a> ve aç. Sonra AIDE’yi Uygulamalar klasörüne sürükle.'],
    allow: ['Bir kez izin ver', 'AIDE’yi aç. Bu erken sürüm henüz Apple’a kayıtlı olmadığı için Mac’in onu ilk seferde engeller. Mesajı kapat, ama AIDE’yi Çöp Sepeti’ne taşıma. Sonra Sistem Ayarları’nı aç, Gizlilik ve Güvenlik’e git, aşağı kaydır ve Yine de Aç’a tıkla. Mac’in bir kez daha sorar ve parolanı ister. Bu düğme, AIDE’yi açmayı denedikten sonra yaklaşık bir saat boyunca görünür. <a href="https://support.apple.com/tr-tr/102445">Apple burada anlatıyor</a>.'],
    connect: ['Projeni aç ve bağla', 'AIDE’de bir klasör aç, açıklamaların kimin için olduğunu seç ve “Connect Claude Code” düğmesine bas.'],
    prompt: ['Her zamanki gibi yaz', 'Claude Code’u aynı klasörde başlat ve bir şey iste. İlk adım AIDE’de görünür.'],
  },
  needs: {
    title: 'Neler gerekli',
    list: [
      'Apple çipli ve macOS {{macos}} veya sonrası yüklü bir Mac',
      '<a href="https://code.claude.com/docs/en/overview">Claude Code</a>: Anthropic’in kod yazan yapay zekâsı, kurulu ve oturumu açık olmalı. Terminalde veya Mac’teki Claude uygulamasında çalışır.',
      'Claude uygulamasını kullanıyorsan ve AIDE’de soru sormak istiyorsan terminalde <code>claude</code> komutu da gerekir',
    ],
  },
  does: {
    title: 'Mac’inde ne yapar',
    list: [
      'AIDE projeni yalnızca okur. Değişiklikleri Claude Code yapar.',
      'Dersler ve “Şunu kontrol et” için Claude Code, kullanıcı klasöründeki <code>.aide</code> klasörüne kısa notlar yazar. AIDE bunları hemen ardından siler.',
      '“Connect Claude Code”, AIDE’yi tüm projelerin için Claude Code ayarlarına ekler. AIDE yalnızca proje açıkken devreye girer. Geri almak için “File” menüsünden “Disconnect Claude Code” seçeneğini seç.',
      'AIDE hesabı da AIDE sunucusu da yok. Açıklamaları Claude Code yazar, sorularını da o cevaplar. Bu yüzden ikisi de Claude kullanım limitinden düşer.',
    ],
  },
  open: {
    title: 'Kodu herkese açık',
    text: 'AIDE açık kaynaklı. GitHub’da nasıl çalıştığına bakabilir, gördüğün hataları bildirebilir ya da kendi sürümünü yapabilirsin. AIDE işine yarıyorsa orada ona bir yıldız ver. Böylece başkaları da AIDE’yi bulur.',
    star: 'GitHub’da yıldız ver',
  },
  closing: 'Bir sonraki isteğin sana bir şey öğretebilir',
  independent: 'AIDE bağımsız bir uygulamadır. Claude Code’u Anthropic geliştirir ve Anthropic’in AIDE ile bir ilgisi yoktur.',
  legalNotice: 'Yasal bilgiler (Impressum)',
};
