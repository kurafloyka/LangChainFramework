# LangChain Framework – 17 örneğin özeti

27 Ara 2026

## Giriş

Proje, LangChain.js v1 ile agent geliştirmeyi 17 numaralı TypeScript örneğiyle anlatır: basit bir model çağrısından başlar, RAG ve MCP'yi birleştiren uçtan uca bir asistana ulaşır ve bu asistanı LangGraph Studio'da görsel olarak çalıştırmayla biter. Her örnek bir öncekinin üzerine tek bir kavram ekler.

- **Senaryo:** Tüm örnekler kurgusal bir kedi kafesi olan Pati Kafe üzerine kuruludur (çalışma saatleri, menü, kediler, rezervasyon).
- **Modeller:** Hepsi yerelde Ollama ile çalışır (`http://localhost:11434`). Sohbet için `qwen3:14b`, küçük model olarak `gemma4:12b`, embedding için `bge-m3` kullanılır. API anahtarı gerekmez.
- **Çalıştırma:** `npx tsx <dosya>.ts` (17 hariç: o örnek `npx langgraphjs dev` ile çalışır)
- **Kaynak:** [github.com/kurafloyka/LangChainFramework](https://github.com/kurafloyka/LangChainFramework)

## Temeller (01–06)

Bu altı örnek, model çağrısından agent'a, ardından context, prompt, yapılandırılmış çıktı ve hafızaya geçer.

### 01 – Modeli doğrudan çağırma

`01-llm-invoke.ts`, `ChatOllama` ile `qwen3:14b` modeline tek bir soru ("Fransa'nın başkenti?") gönderir ve `response.content` değerini yazdırır. Girdi bir mesaj dizisidir, çıktı tek bir mesajdır. Tool döngüsü yoktur; model bir tool çağırmak isterse onu geliştirici çalıştırmalıdır.

### 02 – Agent ve tool

`02-create-agent-tool.ts`, `createAgent` ile iki örnek tool'u (`get_weather`, `get_time`) kullanan bir agent kurar. "Paris'te hava nasıl ve saat kaç?" sorusunda agent iki tool'u da kendisi çağırır, sonuçları modele geri verir ve son cevabı `response.messages` içindeki son mesajda döndürür. Dosya, `llm.invoke` ile `agent.invoke` arasındaki girdi/çıktı farkını açıklar.

### 03 – Çalışma zamanı context'i

`03-runtime-config-dynamic-response.ts`, aynı agent'a aynı soruyu ("Siparişlerim neler?") üç farklı `user_id` ile sorar. `user_id`, `invoke`'un ikinci parametresindeki `context` ile gelir. `get_user_orders` tool'u bu değeri `ToolRuntime` üzerinden okur, böylece her kullanıcı kendi siparişlerini görür. Tanımsız kullanıcı (3) için "Sipariş bulunamadı" döner.

### 04 – System prompt

`04-system-prompt.ts` iki yöntemi karşılaştırır. Sabit `systemPrompt` agent'ı korsan ağzıyla konuşturur. `dynamicSystemPromptMiddleware` ise her çağrıda context'teki `level` değerine göre prompt üretir: aynı "API nedir?" sorusu bir çocuğa ve bir yazılımcıya farklı anlatılır.

### 05 – Yapılandırılmış çıktı

`05-response-schema.ts`, Zod ile bir hava durumu şeması (`city`, `temperature`, `condition`) tanımlar ve `responseFormat` olarak verir. Cevap serbest metin yerine `structuredResponse` nesnesinde gelir, kodda doğrudan kullanılır (örn. sıcaksa "güneş gözlüğünü unutma"). qwen3'ün şemayı doldurması için system prompt ile `extract-…` tool'una yönlendirilmesi ve `numPredict`/`timeout` sınırları da gösterilir.

### 06 – Konuşma hafızası

`06-conversation-memory.ts`, `MemorySaver` checkpointer'ı ile agent'a hafıza ekler. Aynı `thread_id` ile ikinci soruda agent kullanıcının ve kedisinin adını hatırlar. Farklı bir `thread_id` ise yeni bir konuşma başlatır ve hatırlamaz. Hafıza RAM'de tutulur, program kapanınca silinir.

## Middleware ve guardrail'ler (07–09)

Bu üç örnek, agent'ın adımları arasına giren kodla modeli seçmeyi, hatalara dayanmayı ve kişisel veriyi korumayı gösterir.

### 07 – Dinamik model seçimi

`07-middleware-dynamic-model.ts`, `createMiddleware` ve `wrapModelCall` ile her model çağrısını sarar. Hafızadaki mesaj sayısı 3 veya daha azsa küçük model (`gemma4:12b`), fazlaysa büyük model (`qwen3:14b`) seçilir. Aynı konuşma uzadıkça büyük modele geçilir; yeni bir `thread_id` yine küçük modelle başlar.

### 08 – Yedek model, özetleme ve tool seçici

`08-middleware-model-fallback.ts`, 07'nin üzerine üç hazır middleware ekler:

- `modelFallbackMiddleware`: Büyük model bilerek yüklü olmayan `qwen3:32b` seçilir; hata alınınca `qwen3:14b` devreye girer.
- `summarizationMiddleware`: Hafıza 6 mesaja veya 1000 token'a ulaşınca eski mesajlar özetlenir, son 2 mesaj korunur. Agent özetten sonra da isimleri hatırlar.
- `llmToolSelectorMiddleware`: Dört tool içinden soruya uygun en fazla 2 tanesi ayrı bir model çağrısıyla seçilir.

Dosya middleware sırasının neden önemli olduğunu da açıklar: fallback, dinamik model seçiminden sonra gelmelidir, yoksa seçici yedek modeli ezer.

### 09 – Kişisel veri (PII) koruması

`09-guardrails-pii-filter.ts`, `piiMiddleware` ile kişisel bilgileri model görmeden işler:

- E-posta: `redact` → `[REDACTED_EMAIL]`
- Kredi kartı: `mask` → yalnızca son 4 hane görünür
- TC kimlik (regex ile özel dedektör): `block` → istek modele hiç gitmez, `PIIDetectionError` yakalanır
- Telefon (regex): `redact`, `applyToToolResults` ile tool sonucundaki numara da gizlenir

Ayrı bir middleware, modelin gerçekte gördüğü mesajı yazdırarak filtrenin etkisini görünür kılar.

## RAG (10–14)

Bu beş örnek, modelin bilmediği Pati Kafe belgelerinden cevap üretmeyi önce sıfırdan, sonra hazır LangChain parçalarıyla kurar. Her örnekte belgede olmayan bir kontrol sorusu ("Wi-fi şifresi?", "Otopark var mı?") modelin uydurmadığını sınar.

### 10 – Sıfırdan RAG

`10-rag-retrieval-agent.ts`, RAG pipeline'ını kütüphane kullanmadan kurar. Koddaki kısa bir el kitabı metni paragraflara bölünür, `bge-m3` ile vektöre çevrilir ve basit bir dizide saklanır. Arama, elle yazılmış cosine similarity ile en yakın 2 parçayı bulur. Retriever, `search_handbook` adlı bir tool olarak agent'a verilir; cevaplarda `[kural-1]` gibi kaynak gösterilir.

### 11 – Tek PDF ile RAG

`11-rag-pdf-loader.ts`, kaynağı bir PDF'e (`data/pati-kafe-el-kitabi.pdf`) taşır. `PDFLoader` her sayfayı bir Document yapar, `RecursiveCharacterTextSplitter` 400 karakterlik ve 50 karakter örtüşen parçalar üretir. 10'daki elle yazılmış store'un yerini `MemoryVectorStore` alır. Cevaplarda sayfa numarası gösterilir; kendi PDF'iniz komut satırından verilebilir.

### 12 – 2-Step RAG

`12-two-step-rag-middleware.ts`, aramayı agent'ın tool'u olmaktan çıkarır. `dynamicSystemPromptMiddleware` her model çağrısından önce kullanıcının sorusuyla 3 parça arar ve bunları system prompt'a ekler. Agent'ın hiç tool'u yoktur, her soru tek model çağrısıyla cevaplanır. Dosya, 11'deki Agentic RAG ile bu yaklaşımın artı ve eksilerini karşılaştırır.

### 13 – Birden çok PDF

`13-rag-multiple-pdfs.ts`, `DirectoryLoader` ile `data/` klasöründeki 3 PDF'i (el kitabı, menü, kedi profilleri) tek bir vektör store'a yükler. `asRetriever({ k: 4 })` standart retriever arayüzünü kullanır. Cevaplarda `[dosya, sayfa]` kaynağı gösterilir; bazı sorular ("Tarçın'ı sahiplenmenin ücreti ve süreci") iki belgeyi birlikte gerektirir.

### 14 – Word belgeleri

`14-rag-word-docs.ts`, 13'teki pipeline'da yalnızca loader'ı değiştirir: `DocxLoader` (mammoth) ile `data-word/` klasöründeki 2 .docx dosyası okunur. Word'de sayfa olmadığı için her dosya tek Document olur ve kaynak olarak yalnızca dosya adı gösterilir. Dosya, tabloların düz metne nasıl dönüştüğünü de açıklar.

## MCP ve uçtan uca agent (15–16)

Son iki örnek, tool'ları ayrı bir MCP server'a taşır ve önceki tüm parçaları tek bir agent'ta birleştirir.

### 15 – MCP tool'ları ile agent

`15-mcp-tools-agent.ts`, `MCPAdapter` ile `mcp-servers/pati-kafe-mcp-server.ts` dosyasını stdio üzerinden alt süreç olarak başlatır. Server'daki 5 tool (`get_today`, `next_weekday`, `check_availability`, `create_reservation`, `list_reservations`) LangChain tool'una çevrilip agent'a verilir. Agent rezervasyon sorularını cevaplar: dolu bir cumartesi 10 kişiyi reddeder, pazartesi kafe kapalı olduğu için rezervasyon yapılmaz. Server, modelin uydurduğu veya geçmiş tarihleri açıklayıcı bir hatayla geri çevirir. `think: false` ile qwen3'ün uzun düşünme çıktısı kapatılır.

### 16 – Agentic RAG + MCP + doğrulama

`16-agentic-rag-mcp-langchain-tools.ts`, 13, 14 ve 15'i birleştirir. Agent'ın tool'ları:

- `search_documents`: PDF ve Word belgelerinin tamamında arama (RAG)
- `calculate_total`: indirimli toplam tutarı kodda hesaplar, böylece model aritmetik hatası yapmaz
- MCP server'daki tarih ve rezervasyon tool'ları

Tek bir soruda agent önce belgede fiyatı arar, hesaplar, tarihi bulur, yer kontrol eder ve rezervasyonu oluşturur. `afterModel` hook'u olan bir doğrulama middleware'i, modelin "rezervasyon yapıldı" deyip tool çağırmamasını veya hesaplanan toplamı cevaba yazmamasını yakalar. Bu durumda düzeltme mesajı ekleyip `jumpTo: "model"` ile modeli en fazla 2 kez yeniden çalıştırır.

## LangGraph Studio (17)

Son örnek yeni bir agent yazmaz; 16'daki agent'ı bir sunucuda çalıştırıp tarayıcıdan izlemeyi gösterir.

### 17 – Agent'ı LangGraph Studio'da çalıştırma

`17-langgraph-studio-agent.ts`, 16'daki tool'ların aynısıyla (`search_documents`, `calculate_total` ve MCP tool'ları) bir agent kurar, ama soruları kendisi sormaz: agent'ı `export const agent` ile dışarı verir. Proje kökündeki `langgraph.json`, bu export'u `pati_kafe` adıyla tanımlar. `npx langgraphjs dev` komutu dosyayı yükleyip agent'ı `http://localhost:2024` adresinde bir API olarak sunar; LangGraph Studio (smith.langchain.com, ücretsiz LangSmith hesabıyla) bu sunucuya bağlanır. Studio'da graph görünümü, her adımdaki mesajlar ve tool çağrıları ile konuşma geçmişi (thread'ler) incelenebilir.

Yeni kavram human-in-the-loop'tur: `humanInTheLoopMiddleware`, `create_reservation` çalışmadan önce agent'ı durdurur (interrupt). Kullanıcı Studio'da rezervasyon bilgilerini görür ve onaylar (approve), değiştirir (edit) ya da reddeder (reject). Diğer tool'lar onay beklemeden çalışır. Interrupt için gereken kalıcılığı dev sunucusu sağladığından koda checkpointer verilmez. Kurulum ve çalıştırma adımları README'nin "17 – LangGraph Studio" bölümündedir.

## Özet tablo

| # | Konu | Öne çıkan API | Veri / kaynak |
| --- | --- | --- | --- |
| 01 | Modeli doğrudan çağırma | `ChatOllama.invoke` | Tek soru |
| 02 | Agent ve tool döngüsü | `createAgent`, `tool` | Örnek hava/saat tool'ları |
| 03 | Çalışma zamanı context'i | `contextSchema`, `ToolRuntime` | Bellekteki siparişler |
| 04 | Sabit ve dinamik system prompt | `dynamicSystemPromptMiddleware` | — |
| 05 | Yapılandırılmış çıktı | `responseFormat`, Zod | Örnek hava tool'u |
| 06 | Konuşma hafızası | `MemorySaver`, `thread_id` | — |
| 07 | Dinamik model seçimi | `createMiddleware`, `wrapModelCall` | — |
| 08 | Yedek model, özetleme, tool seçici | `modelFallbackMiddleware`, `summarizationMiddleware`, `llmToolSelectorMiddleware` | 4 örnek tool |
| 09 | PII koruması | `piiMiddleware` | Sahte müşteri verisi |
| 10 | Sıfırdan RAG | `OllamaEmbeddings`, elle cosine | Koddaki metin |
| 11 | Tek PDF ile RAG | `PDFLoader`, `RecursiveCharacterTextSplitter`, `MemoryVectorStore` | 1 PDF |
| 12 | 2-Step RAG | `dynamicSystemPromptMiddleware` | 1 PDF |
| 13 | Birden çok PDF | `DirectoryLoader`, `asRetriever` | 3 PDF |
| 14 | Word belgeleri | `DocxLoader` | 2 DOCX |
| 15 | MCP tool'ları | `MCPAdapter` (stdio) | MCP server, 5 tool |
| 16 | Agentic RAG + MCP + doğrulama | `afterModel`, `jumpTo` | 3 PDF, 2 DOCX, MCP |
| 17 | LangGraph Studio + rezervasyon onayı | `langgraph.json`, `humanInTheLoopMiddleware` | 3 PDF, 2 DOCX, MCP |
