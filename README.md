# LangChain Framework – Adım Adım Agent, RAG ve MCP Örnekleri

LangChain.js (v1) ile **yerel modeller (Ollama)** üzerinde agent geliştirmeyi temelden başlayıp uçtan uca bir
"Agentic RAG + MCP" asistanına kadar götüren, numaralandırılmış 16 TypeScript örneği.
Tüm örnekler kurgusal bir kedi kafesi olan **Pati Kafe** senaryosu üzerine kuruludur ve
kod içi açıklamalar Türkçedir.

> Bulut API anahtarı gerekmez: tüm sohbet ve embedding modelleri `http://localhost:11434` üzerinden Ollama ile çalışır.

---

## İçindekiler

- [Gereksinimler](#gereksinimler)
- [Kurulum ve çalıştırma](#kurulum-ve-çalıştırma)
- [Örnekler](#örnekler)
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
| `bge-m3` | RAG örneklerinde (10–16) embedding modeli, Türkçe destekli |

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

## Proje yapısı

```
.
├── 01-…16-*.ts                  # Numaralı, bağımsız çalışan örnekler
├── mcp-servers/
│   └── pati-kafe-mcp-server.ts  # stdio MCP server: tarih ve rezervasyon tool'ları
├── data/                        # RAG için örnek PDF'ler (el kitabı, menü, kedi profilleri)
├── data-word/                   # RAG için örnek Word belgeleri (personel prosedürleri, etkinlik takvimi)
├── package.json
└── .env.example
```

---

## Proje analizi

> Analiz tarihi: 27 Aralık 2026 – kaynak kodun statik incelemesine dayanır (örnekler bu analiz sırasında çalıştırılmadı).

### Genel değerlendirme

Proje bir **öğrenme / eğitim deposu** olarak çok iyi kurgulanmış. Her dosya bir öncekinin üzerine tek bir
kavram ekliyor ve aradaki farkı başlık yorumunda açıkça anlatıyor (ör. 11 → 12: "Agentic RAG" ile "2-Step RAG"
karşılaştırması, 13 → 14: yalnızca loader'ın değiştiği vurgusu). Bu sayede depo hem kod örneği hem de
Türkçe bir ders notu gibi okunabiliyor.

**Kapsanan konular:** LLM çağrısı → agent/tool döngüsü → runtime context → system prompt → yapılandırılmış çıktı →
hafıza → middleware (model seçimi, fallback, özetleme, tool seçimi) → guardrail'ler (PII) → RAG (sıfırdan, PDF,
çoklu PDF, Word, 2-step) → MCP → hepsinin birleştiği agentic RAG.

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

### Tespit edilen sorunlar ve iyileştirme önerileri

| Öncelik | Bulgu | Öneri |
|---------|-------|-------|
| Yüksek | `.env` dosyası bir API anahtarı içeriyor ama hiçbir örnek `dotenv`/`process.env` kullanmıyor. | `.env` git dışında tutuldu (`.gitignore`). Kullanılmıyorsa anahtarı silmek / iptal etmek daha güvenli. |
| Orta | `@langchain/classic` 11–16'da import ediliyor ama `package.json`'da doğrudan bağımlılık değil; yalnızca `@langchain/community` üzerinden dolaylı geliyor. | `npm install --legacy-peer-deps @langchain/classic` ile açıkça eklenmeli; aksi halde bir güncellemede kırılabilir. |
| Orta | `.env` içindeki değişken adı `ANTROPIC_API_KEY` (yazım hatası). LangChain `ANTHROPIC_API_KEY` bekler. | İleride Anthropic modeli kullanılacaksa adı düzeltilmeli (`.env.example` doğru adı içeriyor). |
| Düşük | `@langchain/anthropic`, `@langchain/openai` ve `dotenv` kurulu ama kullanılmıyor. | Kaldırılabilir ya da bulut modeline geçiş örneği eklenebilir. |
| Düşük | `typescript`, `tsx`, `@types/node` normal `dependencies` içinde; `"main": "index.js"` var olmayan bir dosyayı gösteriyor; `test` script'i boş. | Bunları `devDependencies`'e taşımak, `main`'i kaldırmak ve `"ex:01": "tsx 01-llm-invoke.ts"` gibi script'ler eklemek. |
| Düşük | `tsconfig.json` yok; tip kontrolü yalnızca editöre bırakılmış (`tsx` tip denetimi yapmaz). | `tsconfig.json` (`module: nodenext`, `strict: true`) ekleyip `npx tsc --noEmit` ile CI'da kontrol. |
| Düşük | `calculate_total` ondalıklı indirimlerde kayan nokta hatası üretebilir (ör. `%15` → `127.49999…`); 16'daki doğrulama ise toplamı metin olarak arıyor. | Sonucu `Math.round(x * 100) / 100` ile yuvarlamak; böylece doğrulama da daha sağlam olur. |
| Düşük | Model adı ve `baseUrl` her dosyada tekrar ediyor. | Ortak bir `config.ts` veya ortam değişkeni (`OLLAMA_BASE_URL`, `OLLAMA_MODEL`) ile tek yerden yönetmek. |
| Bilgi | Vektör store ve rezervasyonlar bellekte; her çalıştırmada belgeler yeniden embed ediliyor. | Eğitim için yeterli; üretim için Chroma/pgvector ve kalıcı bir rezervasyon deposu. |
| Bilgi | Otomatik test yok; LLM çıktıları deterministik değil. | MCP server ve `calculate_total` gibi deterministik parçalar için birim testleri yazılabilir. |

### Kod istatistikleri

| Öğe | Değer |
|-----|-------|
| Örnek dosya | 16 (+1 MCP server) |
| TypeScript satırı | ~1.650 (yorumlar dahil) |
| Örnek belge | 3 PDF, 2 DOCX |
| MCP tool | 5 |
| Kullanılan modeller | `qwen3:14b`, `gemma4:12b`, `bge-m3` (Ollama) |
