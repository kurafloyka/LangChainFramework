import "dotenv/config";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { createAgent, dynamicSystemPromptMiddleware } from "langchain";

// 2-Step RAG: retrieval'ı agent'a tool olarak vermek yerine, custom bir middleware
// ile her model çağrısından ÖNCE kendimiz yapıyoruz.
//
// 11'deki yaklaşım (Agentic RAG, tool ile):
//   Soru -> LLM "search_pdf'i çağırayım" der -> tool çalışır -> LLM cevabı yazar
//   + LLM ne zaman / ne arayacağına kendi karar verir (gerekirse birden çok arama)
//   - En az 2 model çağrısı; model aramayı atlayabilir veya kötü sorgu yazabilir
//
// Bu dosyadaki yaklaşım (2-Step RAG, middleware ile):
//   Adım 1 (Retrieve): middleware kullanıcının sorusuyla vector store'da arar
//   Adım 2 (Generate): bulunan parçalar system prompt'a eklenir, LLM tek seferde cevaplar
//   + Arama her zaman yapılır, tek model çağrısı -> daha hızlı ve öngörülebilir
//   - Model aramayı yönlendiremez; soru belgeyle ilgisizse bile arama yapılır
//
// Middleware olarak LangChain'in hazır dynamicSystemPromptMiddleware'ini kullanıyoruz:
// her model çağrısından hemen önce system prompt'u bizim fonksiyonumuz üretir.
// 07'deki wrapModelCall'ın sadeleştirilmiş hali gibi düşünülebilir; orada modeli
// değiştirmiştik, burada system prompt'u değiştiriyoruz.
//
// Gerekli paketler: 11'dekilerle aynı (@langchain/community pdf-parse @langchain/textsplitters @langchain/classic)
//
// Kullanım: npx tsx 12-two-step-rag-middleware.ts [dosyam.pdf]

const baseUrl = "http://localhost:11434";
const pdfPath = process.argv[2] ?? "data/pati-kafe-el-kitabi.pdf";

// --- Indexing: PDF -> chunks -> embeddings -> Vector Store (11 ile aynı) ---
const pages = await new PDFLoader(pdfPath).load();
const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 400, chunkOverlap: 50 });
const chunks = await splitter.splitDocuments(pages);
console.log(`PDF okundu: ${pdfPath} (${pages.length} sayfa, ${chunks.length} parça)`);

const embeddings = new OllamaEmbeddings({ model: "bge-m3", baseUrl });
// Önce boş bir store oluşturulur, sonra addDocuments ile parçalar eklenir:
// addDocuments her parçanın embedding'ini hesaplar (bge-m3) ve parçayla birlikte saklar.
// (Kısa yolu: MemoryVectorStore.fromDocuments(chunks, embeddings) -> ikisini tek adımda yapar.)
// addDocuments daha sonra yeni belgeler eklemek için de tekrar çağrılabilir.
const vectorStore = new MemoryVectorStore(embeddings);
await vectorStore.addDocuments(chunks);

// --- Custom Middleware: Retrieval ---
// dynamicSystemPromptMiddleware((state, runtime) => string)
// Verdiğimiz fonksiyon her model çağrısından önce çalışır ve döndürdüğü metin
// o çağrının system prompt'u olur (createAgent'taki systemPrompt'un yerine geçer):
//   1. state.messages içinden son kullanıcı mesajını bulur
//   2. similaritySearch ile vector store'da en benzer K parçayı bulur (Adım 1: Retrieve)
//   3. Talimatlar + bulunan parçalardan system prompt'u oluşturur
//   4. Agent bu prompt ile modeli çağırır (Adım 2: Generate)
//
// Not: Bulunan parçalar mesaj geçmişine (state) yazılmaz, yalnızca bu çağrının
// prompt'una eklenir. Böylece konuşma geçmişi şişmez.
const K = 3;

const INSTRUCTIONS =
    "Türkçe ve en fazla 2 cümleyle cevap ver. Yalnızca aşağıda verilen belge parçalarını kullan. " +
    "Cevabın sonunda sayfa numarasını yaz, örn. [sayfa 2]. " +
    "Bilgi parçalarda yoksa uydurma, sayfa numarası da yazma; yalnızca 'Bu bilgi belgede yok.' de.";

const retrievalMiddleware = dynamicSystemPromptMiddleware(async (state) => {
    const lastUserMessage = [...state.messages].reverse().find((m) => m.getType() === "human");
    const query = typeof lastUserMessage?.content === "string" ? lastUserMessage.content : "";
    if (!query) return INSTRUCTIONS;

    // similaritySearch: sorgunun embedding'ini hesaplar ve en benzer K Document'ı döndürür.
    // Skorları da görmek istersen: similaritySearchWithScore(query, K) -> [Document, score][]
    const docs = await vectorStore.similaritySearch(query, K);

    console.log(`  (middleware: "${query}" için ${docs.length} parça bulundu)`);
    const context = docs
        .map((doc) => {
            const page = doc.metadata.loc?.pageNumber;
            const preview = doc.pageContent.replace(/\s+/g, " ").slice(0, 60);
            console.log(`    [sayfa ${page}] ${preview}...`);
            return `[sayfa ${page}] ${doc.pageContent}`;
        })
        .join("\n\n");

    return `${INSTRUCTIONS}\n\nBelgeden bulunan parçalar:\n${context}`;
});

// --- Agent with RAG ---
// tools: [] -> model arama yapamaz; bağlamı middleware hazır getirir.
// Sonuç: her soru için tek bir model çağrısı.
// systemPrompt'u burada vermiyoruz; middleware her çağrıda kendisi üretiyor.
const agent = createAgent({
    model: new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0 }),
    tools: [],
    middleware: [retrievalMiddleware],
});

for (const question of [
    "Resmi tatillerde kaçta açıksınız?", //            sayfa 1
    "Öğrenciysem giriş ücreti ne kadar olur?", //      sayfa 2
    "Kedi sahiplenmenin ücreti ne kadar ve neleri kapsıyor?", // sayfa 3
    "Otopark var mı?", //                              belgede yok
]) {
    console.log(`\nSoru : ${question}`);
    const response = await agent.invoke({ messages: [{ role: "user", content: question }] });
    console.log(`Cevap: ${response.messages[response.messages.length - 1].content}`);
}
