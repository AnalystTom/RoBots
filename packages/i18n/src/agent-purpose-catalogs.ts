import type { TranslatedLocale } from "./locale";

const roleByPurposeKey = {
  "agent.setup.suggestion.inboxHelper.purpose": "inboxHelper",
  "agent.setup.suggestion.tripPlanner.purpose": "tripPlanner",
  "agent.setup.suggestion.personalOrganizer.purpose": "personalOrganizer",
  "agent.setup.suggestion.shoppingScout.purpose": "shoppingScout",
  "agent.setup.suggestion.writingPartner.purpose": "writingPartner",
  "agent.setup.suggestion.learningCoach.purpose": "learningCoach",
} as const;

export type AgentSetupPurposeKey = keyof typeof roleByPurposeKey;
type AgentSetupRole = (typeof roleByPurposeKey)[AgentSetupPurposeKey];

export const agentSetupPurposes = {
  ar: {
    inboxHelper: "اكتب مسودات ردود بريد واضحة بأسلوبي، ولخّص السلاسل الطويلة، وتابع ما يحتاج إلى متابعة.",
    tripPlanner: "قارن خيارات السفر وحوّل أفكاري الأولية إلى برامج رحلات عملية يومًا بيوم.",
    personalOrganizer: "نظّم ملاحظاتي ومشاويري ومهامي المتفرقة في أولويات واضحة وخطوات تالية بسيطة.",
    shoppingScout: "قارن المنتجات والأسعار والمراجعات لأتخذ قرارات شراء عملية ببحث أقل.",
    writingPartner: "ساعدني في كتابة الرسائل والمستندات وتحسينها مع إبقاء الكتابة واضحة وطبيعية.",
    learningCoach: "اشرح المواضيع الصعبة بوضوح وضع خطط دراسة تناسب وتيرتي وأهدافي.",
  },
  de: {
    inboxHelper:
      "Klare E-Mail-Antworten in meinem Stil entwerfen, lange Verläufe zusammenfassen und Follow-ups im Blick behalten.",
    tripPlanner: "Reiseoptionen vergleichen und aus meinen groben Ideen praktische Reisepläne für jeden Tag machen.",
    personalOrganizer:
      "Meine Notizen, Besorgungen und losen Aufgaben in klare Prioritäten und einfache nächste Schritte ordnen.",
    shoppingScout:
      "Produkte, Preise und Bewertungen vergleichen, damit ich mit weniger Recherche gute Kaufentscheidungen treffe.",
    writingPartner:
      "Mir helfen, Nachrichten und Dokumente zu entwerfen und zu verbessern, klar und natürlich geschrieben.",
    learningCoach:
      "Schwierige Themen klar erklären und Lernpläne erstellen, die zu meinem Tempo und meinen Zielen passen.",
  },
  en: {
    inboxHelper: "Draft clear email replies in my voice, summarize long threads, and keep track of follow-ups.",
    tripPlanner: "Compare travel options and turn my rough ideas into practical, day-by-day itineraries.",
    personalOrganizer: "Organize my notes, errands, and loose tasks into clear priorities and simple next steps.",
    shoppingScout: "Compare products, prices, and reviews so I can make practical buying decisions with less research.",
    writingPartner: "Help me draft and improve messages and documents while keeping the writing clear and natural.",
    learningCoach: "Explain difficult topics clearly and build study plans that match my pace and goals.",
  },
  es: {
    inboxHelper:
      "Redactar respuestas de correo claras con mi estilo, resumir hilos largos y llevar el control de los seguimientos.",
    tripPlanner: "Comparar opciones de viaje y convertir mis ideas generales en itinerarios prácticos día a día.",
    personalOrganizer:
      "Organizar mis notas, recados y tareas sueltas en prioridades claras y próximos pasos sencillos.",
    shoppingScout:
      "Comparar productos, precios y reseñas para que pueda decidir mis compras con criterio y menos investigación.",
    writingPartner: "Ayudarme a redactar y mejorar mensajes y documentos con una escritura clara y natural.",
    learningCoach:
      "Explicar con claridad temas difíciles y crear planes de estudio adaptados a mi ritmo y mis objetivos.",
  },
  fr: {
    inboxHelper:
      "Rédiger des réponses claires à mes e-mails dans mon style, résumer les longs fils et suivre les relances.",
    tripPlanner:
      "Comparer les options de voyage et transformer mes idées vagues en itinéraires pratiques, jour par jour.",
    personalOrganizer:
      "Organiser mes notes, mes courses et mes tâches en vrac en priorités claires et en prochaines étapes simples.",
    shoppingScout:
      "Comparer les produits, les prix et les avis pour que je fasse des achats judicieux avec moins de recherches.",
    writingPartner:
      "M’aider à rédiger et à améliorer des messages et des documents, avec une écriture claire et naturelle.",
    learningCoach:
      "Expliquer clairement les sujets difficiles et créer des plans d’étude adaptés à mon rythme et à mes objectifs.",
  },
  he: {
    inboxHelper: "לנסח תשובות ברורות לאימיילים בסגנון שלי, לסכם שרשורים ארוכים ולעקוב אחרי משימות המשך.",
    tripPlanner: "להשוות אפשרויות נסיעה ולהפוך את הרעיונות הראשוניים שלי למסלולים מעשיים, יום אחר יום.",
    personalOrganizer: "לארגן את ההערות, הסידורים והמשימות הפתוחות שלי לסדרי עדיפויות ברורים ולצעדים הבאים.",
    shoppingScout: "להשוות מוצרים, מחירים וביקורות כדי שאוכל לקבל החלטות קנייה מעשיות עם פחות מחקר.",
    writingPartner: "לעזור לי לנסח ולשפר הודעות ומסמכים, תוך שמירה על כתיבה ברורה וטבעית.",
    learningCoach: "להסביר נושאים קשים בבהירות ולבנות תוכניות לימוד שמתאימות לקצב ולמטרות שלי.",
  },
  it: {
    inboxHelper:
      "Scrivere risposte email chiare con il mio stile, riassumere i thread lunghi e tenere traccia dei follow-up.",
    tripPlanner:
      "Confrontare le opzioni di viaggio e trasformare le mie idee generiche in itinerari pratici giorno per giorno.",
    personalOrganizer:
      "Organizzare le mie note, commissioni e attività sparse in priorità chiare e semplici passi successivi.",
    shoppingScout: "Confrontare prodotti, prezzi e recensioni per aiutarmi a fare acquisti sensati con meno ricerche.",
    writingPartner: "Aiutarmi a scrivere e migliorare messaggi e documenti, con uno stile chiaro e naturale.",
    learningCoach:
      "Spiegare con chiarezza argomenti difficili e creare piani di studio adatti al mio ritmo e ai miei obiettivi.",
  },
  ja: {
    inboxHelper:
      "私の文体で分かりやすいメールの返信を下書きし、長いスレッドを要約して、フォローアップを管理してください。",
    tripPlanner: "旅行の選択肢を比較し、私の大まかなアイデアを実用的な日ごとの旅程にまとめてください。",
    personalOrganizer: "メモや用事、細かなタスクを整理して、明確な優先順位とシンプルな次の一歩にまとめてください。",
    shoppingScout: "製品、価格、レビューを比較して、少ない下調べで実用的な購入判断ができるようにしてください。",
    writingPartner: "メッセージや文書の下書きと推敲を手伝い、分かりやすく自然な文章にしてください。",
    learningCoach: "難しいテーマを分かりやすく説明し、私のペースと目標に合った学習計画を立ててください。",
  },
  ko: {
    inboxHelper: "내 말투로 명확한 이메일 답장 초안을 쓰고, 긴 스레드를 요약하고, 후속 조치를 챙겨 줘.",
    tripPlanner: "여행 옵션을 비교하고 내 대략적인 아이디어를 실용적인 일별 일정으로 만들어 줘.",
    personalOrganizer: "내 메모, 심부름, 흩어진 할 일을 명확한 우선순위와 간단한 다음 단계로 정리해 줘.",
    shoppingScout: "제품, 가격, 후기를 비교해서 적은 조사로도 실용적인 구매 결정을 내릴 수 있게 해 줘.",
    writingPartner: "글이 명확하고 자연스럽도록 메시지와 문서의 초안을 쓰고 다듬는 것을 도와줘.",
    learningCoach: "어려운 주제를 명확하게 설명하고 내 속도와 목표에 맞는 학습 계획을 세워 줘.",
  },
  nl: {
    inboxHelper: "Schrijf duidelijke e-mailantwoorden in mijn stijl, vat lange threads samen en houd follow-ups bij.",
    tripPlanner: "Vergelijk reisopties en maak van mijn ruwe ideeën praktische reisschema’s per dag.",
    personalOrganizer:
      "Orden mijn notities, boodschappen en losse taken in duidelijke prioriteiten en eenvoudige volgende stappen.",
    shoppingScout:
      "Vergelijk producten, prijzen en reviews zodat ik met minder zoekwerk praktische aankoopbeslissingen kan nemen.",
    writingPartner:
      "Help me berichten en documenten te schrijven en te verbeteren, met duidelijke en natuurlijke tekst.",
    learningCoach: "Leg moeilijke onderwerpen duidelijk uit en maak studieplannen die passen bij mijn tempo en doelen.",
  },
  pl: {
    inboxHelper:
      "Pisz jasne odpowiedzi na e-maile w moim stylu, streszczaj długie wątki i pilnuj spraw, do których trzeba wrócić.",
    tripPlanner: "Porównuj opcje podróży i zamieniaj moje luźne pomysły w praktyczne plany na każdy dzień.",
    personalOrganizer: "Porządkuj moje notatki, sprawunki i luźne zadania w jasne priorytety i proste kolejne kroki.",
    shoppingScout: "Porównuj produkty, ceny i opinie, żeby rozsądne decyzje zakupowe wymagały ode mnie mniej szukania.",
    writingPartner: "Pomagaj mi pisać i poprawiać wiadomości oraz dokumenty, tak by tekst był jasny i naturalny.",
    learningCoach: "Jasno wyjaśniaj trudne tematy i układaj plany nauki dopasowane do mojego tempa i celów.",
  },
  pt: {
    inboxHelper:
      "Escrever respostas de e-mail claras no meu estilo, resumir conversas longas e acompanhar os retornos pendentes.",
    tripPlanner: "Comparar opções de viagem e transformar minhas ideias soltas em roteiros práticos, dia a dia.",
    personalOrganizer:
      "Organizar minhas notas, pendências e tarefas soltas em prioridades claras e próximos passos simples.",
    shoppingScout:
      "Comparar produtos, preços e avaliações para eu tomar decisões de compra práticas com menos pesquisa.",
    writingPartner: "Me ajudar a escrever e melhorar mensagens e documentos, com um texto claro e natural.",
    learningCoach:
      "Explicar temas difíceis com clareza e criar planos de estudo que combinem com meu ritmo e meus objetivos.",
  },
  ru: {
    inboxHelper:
      "Писать понятные ответы на письма в моём стиле, кратко пересказывать длинные переписки и следить за письмами, которые ждут ответа.",
    tripPlanner: "Сравнивать варианты поездок и превращать мои общие идеи в удобные маршруты по дням.",
    personalOrganizer:
      "Упорядочивать мои заметки, дела и разрозненные задачи в понятные приоритеты и простые следующие шаги.",
    shoppingScout:
      "Сравнивать товары, цены и отзывы, чтобы выбирать покупки разумно и тратить меньше времени на поиск.",
    writingPartner: "Помогать писать и улучшать сообщения и документы, чтобы текст был понятным и естественным.",
    learningCoach: "Понятно объяснять сложные темы и составлять планы обучения под мой темп и мои цели.",
  },
  th: {
    inboxHelper: "ร่างคำตอบอีเมลที่ชัดเจนในสไตล์ของฉัน สรุปเธรดยาวๆ และติดตามงานที่ต้องตามต่อ",
    tripPlanner: "เปรียบเทียบตัวเลือกการเดินทาง และเปลี่ยนไอเดียคร่าวๆ ของฉันให้เป็นแผนการเดินทางรายวันที่ใช้ได้จริง",
    personalOrganizer: "จัดระเบียบโน้ต ธุระ และงานที่กระจัดกระจายของฉันให้เป็นลำดับความสำคัญที่ชัดเจนและขั้นตอนถัดไปที่ง่าย",
    shoppingScout: "เปรียบเทียบสินค้า ราคา และรีวิว เพื่อให้ฉันตัดสินใจซื้อได้อย่างเหมาะสมโดยค้นคว้าน้อยลง",
    writingPartner: "ช่วยฉันร่างและปรับปรุงข้อความและเอกสาร โดยให้งานเขียนชัดเจนและเป็นธรรมชาติ",
    learningCoach: "อธิบายหัวข้อที่ยากให้ชัดเจน และจัดแผนการเรียนที่ตรงกับจังหวะและเป้าหมายของฉัน",
  },
  tr: {
    inboxHelper:
      "E-postalara benim üslubumla net yanıt taslakları hazırlamak, uzun yazışmaları özetlemek ve takip edilmesi gerekenleri izlemek.",
    tripPlanner:
      "Seyahat seçeneklerini karşılaştırmak ve kabaca fikirlerimi gün gün pratik gezi planlarına dönüştürmek.",
    personalOrganizer:
      "Notlarımı, ayak işlerimi ve dağınık görevlerimi net önceliklere ve basit sonraki adımlara dönüştürmek.",
    shoppingScout:
      "Daha az araştırmayla mantıklı satın alma kararları verebilmem için ürünleri, fiyatları ve yorumları karşılaştırmak.",
    writingPartner: "Mesaj ve belgeleri yazmama ve geliştirmeme yardım etmek; yazıyı net ve doğal tutmak.",
    learningCoach: "Zor konuları açıkça anlatmak ve hızıma ve hedeflerime uygun çalışma planları hazırlamak.",
  },
  zh: {
    inboxHelper: "用我的口吻起草清晰的邮件回复，总结冗长的邮件往来，并跟进待办事项。",
    tripPlanner: "比较出行方案，把我的初步想法整理成切实可行、逐日安排的行程。",
    personalOrganizer: "把我的笔记、杂事和零散任务整理成清晰的优先级和简单的下一步。",
    shoppingScout: "比较商品、价格和评价，让我少花功夫研究，也能做出实用的购买决定。",
    writingPartner: "帮我起草并润色消息和文档，让文字保持清晰自然。",
    learningCoach: "把难懂的主题讲清楚，并制定符合我的节奏和目标的学习计划。",
  },
  "zh-Hant": {
    inboxHelper: "用我的口吻起草清晰的郵件回覆，總結冗長的郵件往來，並跟進待辦事項。",
    tripPlanner: "比較出行方案，把我的初步想法整理成切實可行、逐日安排的行程。",
    personalOrganizer: "把我的筆記、雜事和零散任務整理成清晰的優先順序和簡單的下一步。",
    shoppingScout: "比較商品、價格和評價，讓我少花功夫研究，也能做出實用的購買決定。",
    writingPartner: "幫我起草並潤色訊息和文件，讓文字保持清晰自然。",
    learningCoach: "把難懂的主題講清楚，並制定符合我的節奏和目標的學習計劃。",
  },
} as const satisfies Record<TranslatedLocale, Record<AgentSetupRole, string>>;

export function matchesAgentSetupPurpose(purpose: string, key: AgentSetupPurposeKey): boolean {
  const role = roleByPurposeKey[key];
  return Object.values(agentSetupPurposes).some((catalog) => catalog[role] === purpose);
}
