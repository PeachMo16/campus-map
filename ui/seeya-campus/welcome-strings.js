// Seeya campus map: the first screen. Before anyone has chosen a language the
// page cannot know which one to speak, so these few lines exist in every
// language it offers, side by side. Everything after this screen comes from
// go-strings.js and the language files.
//
// zh and en were written with the page. The others are drafts by the same
// model that drafted the language files; no native speaker has read them.

export const WELCOME = {
  zh: {
    pick: "选择语言", draft: "初稿", notReady: "这种语言还没准备好。", want: "没有你的语言？点一下，我们就知道有人需要它。", noted: "记下了。",
    title: "一张帮你在校园里找路的地图",
    l1: "在上面搜楼、教室（比如 BA 1160）、TCard、吃的，直接带你过去。",
    l2: "右下角可以问 Seeya。它是模拟的助手：回答来自数据库检索，没有接大模型。",
    l3: "非官方页面，多伦多大学没有参与。定位只留在你的手机上。",
    go: "开始",
  },
  en: {
    pick: "Choose your language", draft: "draft", notReady: "This language is not ready yet.", want: "Don't see your language? Tap it and we will know someone needs it.", noted: "Noted.",
    title: "A map to help you find your way around campus",
    l1: "Search above for a building, a room (for example BA 1160), TCard or food, and it takes you there.",
    l2: "Ask Seeya at the lower right. It is a simulated assistant: its answers come from looking things up in a database, with no language model connected.",
    l3: "Unofficial; the University of Toronto took no part. Your location stays on your phone.",
    go: "Start",
  },
  fr: {
    pick: "Choisissez votre langue", draft: "ébauche", notReady: "Cette langue n'est pas encore prête.", want: "Votre langue n'y est pas ? Touchez-la et nous saurons que quelqu'un en a besoin.", noted: "C'est noté.",
    title: "Une carte pour vous aider à vous repérer sur le campus",
    l1: "Cherchez en haut un bâtiment, une salle (par exemple BA 1160), TCard ou de quoi manger : la carte vous y conduit.",
    l2: "Posez vos questions à Seeya, en bas à droite. C'est un assistant simulé : ses réponses viennent d'une recherche dans une base de données, sans modèle de langage.",
    l3: "Page non officielle ; l'Université de Toronto n'y a pas participé. Votre position reste sur votre téléphone.",
    go: "Commencer",
  },
  "zh-Hant": {
    pick: "選擇語言", draft: "初稿", notReady: "這種語言還沒準備好。", want: "沒有你的語言？點一下，我們就知道有人需要它。", noted: "記下了。",
    title: "一張幫你在校園裡找路的地圖",
    l1: "在上面搜尋大樓、教室（例如 BA 1160）、TCard、吃的，直接帶你過去。",
    l2: "右下角可以問 Seeya。它是模擬的助手：回答來自資料庫檢索，沒有接大型語言模型。",
    l3: "非官方頁面，多倫多大學沒有參與。定位只留在你的手機上。",
    go: "開始",
  },
  hi: {
    pick: "अपनी भाषा चुनें", draft: "ड्राफ़्ट", notReady: "यह भाषा अभी तैयार नहीं है।", want: "आपकी भाषा नहीं दिख रही? उस पर टैप करें, हमें पता चल जाएगा कि किसी को इसकी ज़रूरत है।", noted: "नोट कर लिया।",
    title: "कैंपस में रास्ता ढूँढने में मदद करने वाला नक्शा",
    l1: "ऊपर बिल्डिंग, कमरा (जैसे BA 1160), TCard या खाना खोजें, और यह आपको वहाँ तक ले जाएगा।",
    l2: "नीचे दाईं ओर Seeya से पूछें। यह एक सिम्युलेटेड सहायक है: इसके जवाब डेटाबेस में खोज से आते हैं, कोई भाषा मॉडल नहीं जुड़ा है।",
    l3: "यह आधिकारिक पेज नहीं है; University of Toronto का इसमें कोई हाथ नहीं है। आपकी लोकेशन आपके फ़ोन पर ही रहती है।",
    go: "शुरू करें",
  },
  pa: {
    pick: "ਆਪਣੀ ਭਾਸ਼ਾ ਚੁਣੋ", draft: "ਡਰਾਫਟ", notReady: "ਇਹ ਭਾਸ਼ਾ ਹਾਲੇ ਤਿਆਰ ਨਹੀਂ ਹੈ।", want: "ਤੁਹਾਡੀ ਭਾਸ਼ਾ ਨਹੀਂ ਦਿਸ ਰਹੀ? ਉਸ ਉੱਤੇ ਟੈਪ ਕਰੋ, ਸਾਨੂੰ ਪਤਾ ਲੱਗ ਜਾਵੇਗਾ ਕਿ ਕਿਸੇ ਨੂੰ ਇਸ ਦੀ ਲੋੜ ਹੈ।", noted: "ਨੋਟ ਕਰ ਲਿਆ।",
    title: "ਕੈਂਪਸ ਵਿੱਚ ਰਾਹ ਲੱਭਣ ਵਿੱਚ ਮਦਦ ਕਰਨ ਵਾਲਾ ਨਕਸ਼ਾ",
    l1: "ਉੱਪਰ ਬਿਲਡਿੰਗ, ਕਮਰਾ (ਜਿਵੇਂ BA 1160), TCard ਜਾਂ ਖਾਣਾ ਲੱਭੋ, ਅਤੇ ਇਹ ਤੁਹਾਨੂੰ ਉੱਥੇ ਤੱਕ ਲੈ ਜਾਵੇਗਾ।",
    l2: "ਹੇਠਾਂ ਸੱਜੇ ਪਾਸੇ Seeya ਨੂੰ ਪੁੱਛੋ। ਇਹ ਇੱਕ ਸਿਮੂਲੇਟਡ ਸਹਾਇਕ ਹੈ: ਇਸ ਦੇ ਜਵਾਬ ਡੇਟਾਬੇਸ ਵਿੱਚ ਖੋਜ ਤੋਂ ਆਉਂਦੇ ਹਨ, ਕੋਈ ਭਾਸ਼ਾ ਮਾਡਲ ਨਹੀਂ ਜੁੜਿਆ।",
    l3: "ਇਹ ਅਧਿਕਾਰਤ ਪੰਨਾ ਨਹੀਂ ਹੈ; University of Toronto ਦਾ ਇਸ ਵਿੱਚ ਕੋਈ ਹਿੱਸਾ ਨਹੀਂ। ਤੁਹਾਡੀ ਲੋਕੇਸ਼ਨ ਤੁਹਾਡੇ ਫ਼ੋਨ ਉੱਤੇ ਹੀ ਰਹਿੰਦੀ ਹੈ।",
    go: "ਸ਼ੁਰੂ ਕਰੋ",
  },
  ko: {
    pick: "언어 선택", draft: "초안", notReady: "이 언어는 아직 준비되지 않았어요.", want: "원하는 언어가 없나요? 눌러 주시면 필요한 분이 있다는 걸 알 수 있어요.", noted: "기록했어요.",
    title: "캠퍼스에서 길을 찾도록 도와주는 지도",
    l1: "위에서 건물, 강의실(예: BA 1160), TCard, 먹을 곳을 검색하면 바로 안내해요.",
    l2: "오른쪽 아래에서 Seeya에게 물어보세요. 시뮬레이션 도우미예요: 답은 데이터베이스 검색에서 나오고, 언어 모델은 연결되어 있지 않아요.",
    l3: "비공식 페이지예요. University of Toronto는 참여하지 않았어요. 위치 정보는 휴대폰에만 남아요.",
    go: "시작",
  },
  ja: {
    pick: "言語を選ぶ", draft: "下書き", notReady: "この言語はまだ準備できていません。", want: "ご希望の言語がありませんか。タップしていただくと、必要な方がいることが分かります。", noted: "記録しました。",
    title: "キャンパスで道を探すための地図",
    l1: "上の検索欄で建物、教室（例：BA 1160）、TCard、食事を探すと、そこまで案内します。",
    l2: "右下の Seeya に質問できます。シミュレーションのアシスタントです。答えはデータベースの検索によるもので、言語モデルは接続していません。",
    l3: "非公式のページです。University of Toronto は関わっていません。位置情報はお使いのスマートフォンにだけ残ります。",
    go: "はじめる",
  },
};
