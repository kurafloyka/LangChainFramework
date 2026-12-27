# LangChain Framework – Adım Adım Agent, RAG ve MCP Örnekleri

LangChain.js (v1) ile **yerel modeller (Ollama)** üzerinde agent geliştirmeyi temelden başlayıp uçtan uca bir
"Agentic RAG + MCP" asistanına kadar götüren, numaralandırılmış 17 TypeScript örneği (17'si LangGraph Studio ile görsel olarak çalıştırılır).
Tüm örnekler kurgusal bir kedi kafesi olan **Pati Kafe** senaryosu üzerine kuruludur ve
kod içi açıklamalar Türkçedir.

> Bulut API anahtarı gerekmez: tüm sohbet ve embedding modelleri `http://localhost:11434` üzerinden Ollama ile çalışır.

---

## İçindekiler

- [Gereksinimler](#gereksinimler)
- [Kurulum ve çalıştırma](#kurulum-ve-çalıştırma)
- [Örnekler](#örnekler)
- [17 – LangGraph Studio](#17--langgraph-studio)
- [Proje yapısı](#proje-yapısı)
- [Proje analizi](#proje-analizi)

---

## Gereksinimler

| Araç | Not |
|------|-----|
| Node.js 20+ | ESM (`"type": "module"`) ve top-level `await` kullanılır |
| [Ollama](https://ollama.com) | Yerelde çalışıyor olmalı (`ollama serve`) |
| `qwen3:14b` | Ana sohbet / tool-calling modeli (neredeyse tüm örnekler) |
| `gemma4:12b` | 07 ve 08'de "küçük model" olarak |
| `bge-m3` | RAG örneklerinde (10–17) embedding modeli, Türkçe destekli |
| LangSmith hesabı (ücretsiz) | Yalnızca 17: Studio arayüzü smith.langchain.com üzerinde açılır |

```bash
ollama pull qwen3:14b
```

```bash
ollama pull gemma4:12b
```

```bash
ollama pull bge-m3
```

> 08 numaralı örnek, fallback'i göstermek için bilerek **yüklü olmayan** `qwen3:32b` modelini çağırır; bunu indirmeyin.

## Kurulum ve çalıştırma

```bash
npm install --legacy-peer-deps
```

Her örnek bağımsız bir betiktir:

```bash
npx tsx 01-llm-invoke.ts
```

RAG örneklerinde kendi belgelerinizi de verebilirsiniz (sorular örnek belgelere göre yazılmıştır):

```bash
npx tsx 11-rag-pdf-loader.ts dosyam.pdf
```

### LangSmith ile izleme (isteğe bağlı)

Her model çağrısını, tool çağrısını ve middleware adımını [smith.langchain.com](https://smith.langchain.com)'da
trace olarak görmek için `.env` dosyasına şunları yazın (şablon: `.env.example`):

```bash
LANGSMITH_TRACING=true
LANGSMITH_ENDPOINT=https://aws.api.smith.langchain.com
LANGSMITH_API_KEY=lsv2_...
LANGSMITH_AGENT_ID=firstexample
LANGSMITH_AGENT_ENVIRONMENT=local
```

Bu değerleri LangSmith'te **Tracing > Configure environment > .env** sekmesinden kopyalayın; API anahtarını aynı
sayfadaki **Generate API key** düğmesi üretir. `LANGSMITH_ENDPOINT` hesabın bulunduğu bölgeye göre değişir ve
anahtar yalnızca o adreste geçerlidir; bu yüzden sayfada yazan adresi aynen kullanın.

Ek kod gerekmez: LangChain bu değişkenleri görünce trace'leri kendisi gönderir. 01–17'nin hepsi ilk satırda
`import "dotenv/config"` ile `.env`'i yükler; 17 ayrıca `langgraph.json`'daki `"env": ".env"` ile de okur.
Trace'ler LangSmith'te `<AGENT_ID>-<AGENT_ENVIRONMENT>` adlı projede görünür (ör. `firstexample-local`).
Modeller yine yerelde çalışır; LangSmith'e yalnızca girdi/çıktı kayıtları gönderilir. Kapatmak için
`LANGSMITH_TRACING=false`.

`Failed to send multipart request. Received status [403]: Forbidden` hatası çoğunlukla `LANGSMITH_ENDPOINT`'in
eksik veya yanlış olduğu (anahtar başka bölgenin adresine gidiyor) ya da anahtarın iptal edildiği anlamına gelir.
Örnek yine çalışır, yalnızca trace kaydedilmez.

MCP server'ı tek başına tarayıcıdan denemek için:

```bash
npx @modelcontextprotocol/inspector npx tsx mcp-servers/pati-kafe-mcp-server.ts
```

## Örnekler

Her örneğin ayrıntılı açıklaması: [docs/ornekler-ozeti.md](docs/ornekler-ozeti.md)

| # | Dosya | Konu | Öne çıkan API |
|---|-------|------|---------------|
| 01 | `01-llm-invoke.ts` | Modeli doğrudan çağırma | `ChatOllama.invoke` |
| 02 | `02-create-agent-tool.ts` | Agent + tool döngüsü | `createAgent`, `tool` |
| 03 | `03-runtime-config-dynamic-response.ts` | Çalışma zamanı context'i (kullanıcıya göre cevap) | `contextSchema`, `ToolRuntime` |
| 04 | `04-system-prompt.ts` | Sabit ve dinamik system prompt | `dynamicSystemPromptMiddleware` |
| 05 | `05-response-schema.ts` | Yapılandırılmış çıktı | `responseFormat` + Zod, `structuredResponse` |
| 06 | `06-conversation-memory.ts` | Konuşma hafızası | `MemorySaver`, `thread_id` |
| 07 | `07-middleware-dynamic-model.ts` | Konuşma uzunluğuna göre model seçimi | `createMiddleware` / `wrapModelCall` |
| 08 | `08-middleware-model-fallback.ts` | Yedek model, özetleme, tool seçici | `modelFallbackMiddleware`, `summarizationMiddleware`, `llmToolSelectorMiddleware` |
| 09 | `09-guardrails-pii-filter.ts` | Kişisel veri (PII) koruması | `piiMiddleware` (redact / mask / block) |
| 10 | `10-rag-retrieval-agent.ts` | Sıfırdan RAG (elle vektör store + cosine) | `OllamaEmbeddings` |
| 11 | `11-rag-pdf-loader.ts` | Tek PDF ile RAG | `PDFLoader`, `RecursiveCharacterTextSplitter`, `MemoryVectorStore` |
| 12 | `12-two-step-rag-middleware.ts` | 2-Step RAG (aramayı middleware yapar) | `dynamicSystemPromptMiddleware` |
| 13 | `13-rag-multiple-pdfs.ts` | Klasördeki tüm PDF'ler, kaynak gösterimi | `DirectoryLoader`, `asRetriever` |
| 14 | `14-rag-word-docs.ts` | Word (.docx) belgeleriyle RAG | `DocxLoader` (mammoth) |
| 15 | `15-mcp-tools-agent.ts` | MCP server tool'larını agent'a bağlama | `MCPAdapter` (stdio) |
| 16 | `16-agentic-rag-mcp-langchain-tools.ts` | Uçtan uca: RAG + hesaplama + MCP + doğrulama | `afterModel` hook, `jumpTo: "model"` |
| 17 | `17-langgraph-studio-agent.ts` | 16'daki agent'ı LangGraph Studio'da çalıştırma, rezervasyon onayı | `langgraph.json`, `humanInTheLoopMiddleware` |

## 17 – LangGraph Studio

17 numaralı örnek diğerleri gibi `npx tsx` ile çalıştırılmaz. Dosya agent'ı yalnızca oluşturup
`export const agent` ile dışarı verir; agent'ı LangGraph CLI'ın dev sunucusu çalıştırır, Studio da
tarayıcıdan bu sunucuya bağlanır.

```
langgraph.json  ──>  npx langgraphjs dev  ──>  http://localhost:2024 (API)  <──  LangGraph Studio (tarayıcı)
```

### 1. Hazırlık

- Ollama çalışıyor olmalı ve `qwen3:14b` ile `bge-m3` modelleri yüklü olmalı (bkz. [Gereksinimler](#gereksinimler)).
- LangGraph CLI projede devDependency olarak tanımlıdır; `npm install --legacy-peer-deps` ile birlikte kurulur.
  Ayrıca kurmak gerekirse:

  ```bash
  npm install -D --legacy-peer-deps @langchain/langgraph-cli
  ```

- Studio için ücretsiz bir [LangSmith](https://smith.langchain.com) hesabı gerekir. Modeller yine yerelde çalışır;
  LangSmith'e yalnızca arayüz için giriş yapılır.

### 2. `langgraph.json`

Proje kökündeki bu dosya, sunucuya hangi dosyadaki hangi export'u `pati_kafe` adıyla sunacağını söyler:

```json
{
  "node_version": "20",
  "dependencies": ["."],
  "graphs": {
    "pati_kafe": "./17-langgraph-studio-agent.ts:agent"
  },
  "env": ".env"
}
```

### 3. Sunucuyu başlatma

```bash
npx langgraphjs dev
```

Komutun adı `langgraph` değil, `langgraphjs`. Sunucu açıldığında terminalde iki adres yazar:

- API: `http://localhost:2024`
- Studio UI: `https://smith.langchain.com/studio?baseUrl=http://localhost:2024`

Tarayıcının kendiliğinden açılmasını istemiyorsanız `npx langgraphjs dev --no-browser` kullanın.

### 4. Studio'da deneme

1. Studio UI adresini açın, gerekirse LangSmith'e giriş yapın.
2. Graph olarak `pati_kafe` seçin.
3. Bir mesaj yazın, örneğin:
   `Bu cumartesi kedi yogası için 2 kişilik yer ayırt, adım Ayşe Yılmaz. Ne kadar öderim?`
4. Agent tarihi öğrenir, belgede arar ve müsaitliği kontrol eder. `create_reservation`'dan önce
   **durur** ve onay ister:
   - **approve:** rezervasyon olduğu gibi oluşturulur.
   - **edit:** argümanları (isim, tarih, kişi sayısı…) değiştirip öyle oluşturursunuz.
   - **reject:** tool çalışmaz; model bunu bir tool sonucu olarak görür.

Studio'da graph görünümünü, her adımdaki state'i (mesajlar, tool çağrıları ve sonuçları) ve thread'leri
(konuşma geçmişi) inceleyebilirsiniz.

### Bilinmesi gerekenler

- **checkpointer verilmez:** dev sunucusu kalıcılığı kendisi sağlar. Interrupt'ı kendi kodunuzda kullanırken
  checkpointer'ı (ör. `MemorySaver`, bkz. 06) sizin vermeniz gerekir.
- **Hot reload:** dosyayı kaydettiğinizde sunucu modülü yeniden yükler; belgeler yeniden embed edilir ve MCP
  server yeniden başlar.
- **Loglar:** `console.log` çıktıları Studio'da değil, `npx langgraphjs dev` çalışan terminalde görünür.
- **Bellek içi sunucu:** thread'ler ve MCP server'daki rezervasyonlar sunucu kapanınca silinir. Bu sunucu
  geliştirme içindir; üretim için `npx langgraphjs build` / `up` ile Docker imajı oluşturulur.
- CLI ilk çalıştırmada `.langgraph_api/` klasörünü oluşturur ve `.gitignore`'a ekler.
- **`EADDRINUSE: address already in use ::1:2024`:** 2024 portunda başka bir dev sunucusu zaten çalışıyor.
  O terminalde `Ctrl+C` ile durdurun ya da portu tutan süreci bulun: `lsof -nP -iTCP:2024 -sTCP:LISTEN`.
  Diğer sunucuyu kapatmadan başka bir portta açmak için: `npx langgraphjs dev --port 2025`
  (Studio adresindeki `baseUrl` de buna göre değişir).
- API'yi Studio olmadan denemek için:

  ```bash
  curl -s -X POST localhost:2024/assistants/search -H 'Content-Type: application/json' -d '{}'
  ```

## Proje yapısı

```
.
├── 01-…16-*.ts                  # Numaralı, bağımsız çalışan örnekler
├── 17-langgraph-studio-agent.ts  # Studio için export edilen agent
├── langgraph.json               # LangGraph CLI ayarı (17)
├── mcp-servers/
│   └── pati-kafe-mcp-server.ts  # stdio MCP server: tarih ve rezervasyon tool'ları
├── data/                        # RAG için örnek PDF'ler (el kitabı, menü, kedi profilleri)
├── data-word/                   # RAG için örnek Word belgeleri (personel prosedürleri, etkinlik takvimi)
├── package.json
└── .env.example
```

---

## Proje analizi

> Analiz tarihi: 27 Aralık 2026 – kaynak kodun statik incelemesine dayanır. 17 eklendikten sonra güncellendi; 15, 16 ve 17
> bu güncelleme sırasında çalıştırıldı (17, `npx langgraphjs dev` sunucusunda API üzerinden test edildi; Studio arayüzü denenmedi).

### Genel değerlendirme

Proje bir **öğrenme / eğitim deposu** olarak çok iyi kurgulanmış. Her dosya bir öncekinin üzerine tek bir
kavram ekliyor ve aradaki farkı başlık yorumunda açıkça anlatıyor (ör. 11 → 12: "Agentic RAG" ile "2-Step RAG"
karşılaştırması, 13 → 14: yalnızca loader'ın değiştiği vurgusu). Bu sayede depo hem kod örneği hem de
Türkçe bir ders notu gibi okunabiliyor.

**Kapsanan konular:** LLM çağrısı → agent/tool döngüsü → runtime context → system prompt → yapılandırılmış çıktı →
hafıza → middleware (model seçimi, fallback, özetleme, tool seçimi) → guardrail'ler (PII) → RAG (sıfırdan, PDF,
çoklu PDF, Word, 2-step) → MCP → hepsinin birleştiği agentic RAG → aynı agent'ın LangGraph Studio'da sunulması ve
human-in-the-loop onayı.

### Mimari

```
Kullanıcı sorusu
     │
  Agent (qwen3:14b, createAgent)
     │   middleware zinciri: özetleme → tool seçici → dinamik model → fallback → doğrulama
     ├── LangChain tool'ları  ── search_documents (RAG, MemoryVectorStore + bge-m3)
     │                         └ calculate_total  (deterministik hesaplama)
     └── MCP tool'ları (stdio) ── get_today, next_weekday, check_availability,
                                  create_reservation, list_reservations
                                  (17: create_reservation öncesi insan onayı / interrupt)

17'de aynı agent, langgraph.json ile LangGraph dev sunucusuna (localhost:2024) verilir;
LangGraph Studio bu sunucuya tarayıcıdan bağlanır.
```

### Güçlü yönler

- **Tamamen yerel çalışma:** Ollama sayesinde veri dışarı çıkmıyor, API maliyeti yok.
- **Küçük modellerin zaafları bilinçli olarak ele alınmış:**
  - Aritmetik modele bırakılmamış, `calculate_total` tool'u ile koda taşınmış (16).
  - `afterModel` hook'u ile "rezervasyon yaptım deyip tool çağırmama" gibi halüsinasyonlar yakalanıp model
    en fazla 2 kez yeniden çalıştırılıyor (16) — sonsuz döngü koruması dahil.
  - `think: false` ile qwen3'ün uzun düşünme çıktısı kapatılarak çok adımlı tool çağrıları hızlandırılmış (15, 16).
  - Structured output için qwen3'ün `extract-…` tool'unu çağırması system prompt ile yönlendirilmiş (05).
- **Sunucu tarafı doğrulama:** MCP server, modelin uydurduğu/geçmiş tarihleri reddedip açıklayıcı hata döndürüyor;
  model hatayı görüp kendini düzeltebiliyor.
- **Middleware sırası doğru düşünülmüş ve gerekçelendirilmiş** (08: fallback, dinamik model seçiminden sonra gelmeli).
- **Kaynak gösterimi:** RAG cevaplarında `[dosya, sayfa]` atfı; belgede olmayan bilgi için "uydurma" talimatı ve
  her örnekte bilerek cevapsız bir kontrol sorusu ("Otopark var mı?").
- MCP server'da stdout yerine `console.error` kullanımı (stdio protokolünü bozmamak için) doğru uygulanmış.
- **Geri dönüşü olmayan işlem için insan onayı (17):** `humanInTheLoopMiddleware` yalnızca `create_reservation`'ı
  durduruyor; arama ve hesaplama onaysız çalıştığı için akış yavaşlamıyor. Testte interrupt doğru argümanlarla
  (isim, tarih, saat, kişi sayısı) geldi ve onaydan sonra rezervasyon oluşturuldu.
- **Çalıştırma ile tanımın ayrılması (17):** dosya agent'ı yalnızca `export` ediyor; aynı agent Studio'dan, API'den
  veya ileride `langgraphjs build` ile Docker'dan kullanılabilir.

### Tespit edilen sorunlar ve iyileştirme önerileri

| Öncelik | Bulgu | Öneri |
|---------|-------|-------|
| Düşük | `.env` içindeki `ANTROPIC_API_KEY` adı yanlış yazılmış ve örnek değer içeriyor. | Bulut modeli kullanılacaksa `ANTHROPIC_API_KEY` olarak düzeltmek. LangSmith ayarları (`LANGSMITH_*`) doğru ve tüm örnekler `.env`'i `dotenv/config` ile yüklüyor. |
| Orta | `@langchain/classic` 11–16'da import ediliyor ama `package.json`'da doğrudan bağımlılık değil; yalnızca `@langchain/community` üzerinden dolaylı geliyor. | `npm install --legacy-peer-deps @langchain/classic` ile açıkça eklenmeli; aksi halde bir güncellemede kırılabilir. |
| Düşük | `@langchain/anthropic` ve `@langchain/openai` kurulu ama kullanılmıyor. | Kaldırılabilir ya da bulut modeline geçiş örneği eklenebilir. |
| Düşük | `typescript`, `tsx`, `@types/node` normal `dependencies` içinde; `"main": "index.js"` var olmayan bir dosyayı gösteriyor; `test` script'i boş. | Bunları `devDependencies`'e taşımak, `main`'i kaldırmak ve `"ex:01": "tsx 01-llm-invoke.ts"` gibi script'ler eklemek. |
| Düşük | `tsconfig.json` yok; tip kontrolü yalnızca editöre bırakılmış (`tsx` tip denetimi yapmaz). | `tsconfig.json` (`module: nodenext`, `strict: true`) ekleyip `npx tsc --noEmit` ile CI'da kontrol. |
| Düşük | `calculate_total` ondalıklı indirimlerde kayan nokta hatası üretebilir (ör. `%15` → `127.49999…`); 16'daki doğrulama ise toplamı metin olarak arıyor. | Sonucu `Math.round(x * 100) / 100` ile yuvarlamak; böylece doğrulama da daha sağlam olur. |
| Düşük | Model adı ve `baseUrl` her dosyada tekrar ediyor. | Ortak bir `config.ts` veya ortam değişkeni (`OLLAMA_BASE_URL`, `OLLAMA_MODEL`) ile tek yerden yönetmek. |
| Bilgi | Vektör store ve rezervasyonlar bellekte; her çalıştırmada belgeler yeniden embed ediliyor. | Eğitim için yeterli; üretim için Chroma/pgvector ve kalıcı bir rezervasyon deposu. |
| Orta | `@langchain/langgraph-cli` kurulduktan sonra `npm audit` 3 yüksek önem dereceli açık bildiriyor. | `npm audit` çıktısını inceleyip bağımlılıkları güncellemek; CLI yalnızca geliştirmede kullanıldığı için devDependency olarak tutuldu. |
| Düşük | 17, 16'daki indexing, `search_documents`, `calculate_total` ve MCP kurulum kodunu kopyalıyor; 16'daki doğrulama middleware'i ise 17'de yok. 17'deki testte model toplamı `calculate_total`'ı çağırmadan yazdı (sonuç doğruydu). | Ortak parçaları bir modüle (ör. `shared/pati-kafe-agent.ts`) taşıyıp hem 16'da hem 17'de import etmek; doğrulama middleware'ini 17'ye de eklemek. |
| Düşük | 17'de dosya her kaydedildiğinde (hot reload) belgeler yeniden embed ediliyor ve MCP server yeniden başlıyor; bellekteki rezervasyonlar ve eski MCP alt süreci kapatılmıyor. | Geliştirme için kabul edilebilir; uzun süre açık kalacaksa vector store'u diske kaydetmek ve süreç kapanışında `mcp.close()` çağırmak. |
| Bilgi | `langgraph.json`'da `node_version: "20"` var; yerel ortam Node 24. | `dev` komutu yereldeki Node'u kullanır; bu değer yalnızca `build`/`up` ile oluşturulan Docker imajını etkiler. |
| Bilgi | Otomatik test yok; LLM çıktıları deterministik değil. | MCP server ve `calculate_total` gibi deterministik parçalar için birim testleri yazılabilir. |

### Kod istatistikleri

| Öğe | Değer |
|-----|-------|
| Örnek dosya | 17 (+1 MCP server, `langgraph.json`) |
| TypeScript satırı | ~1.800 (yorumlar dahil) |
| Örnek belge | 3 PDF, 2 DOCX |
| MCP tool | 5 |
| Kullanılan modeller | `qwen3:14b`, `gemma4:12b`, `bge-m3` (Ollama) |
