import "dotenv/config";
import { Document } from "@langchain/core/documents";
import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { createAgent, tool } from "langchain";
import { z } from "zod";

// RAG (Retrieval-Augmented Generation): model cevap vermeden önce
// senin belgelerinden ilgili parçaları bulup okur.
// Model bu belgeleri hiç görmediği için RAG olmadan bu soruları bilemez.
//
// Retrieval Pipeline (docs.langchain.com/oss/javascript/langchain/retrieval):
//
//   Sources -> Document Loaders -> Documents -> Split into chunks -> Turn into embeddings ─┐
//                                                                                          ▼
//                                                                                    Vector Store -> Retriever -> LLM uses retrieved info -> Answer
//                                                                                          ▲
//                                       User Query -> Query embedding ─────────────────────┘
//
// Üst satır (indexing) program başında bir kez çalışır.
// Alt satır (retrieval) her soruda çalışır.
// Agent'ta Retriever bir tool'dur: model ne zaman ve neyi arayacağına kendisi karar verir.
//
// Her parça modülerdir: loader, splitter, embedding modeli veya vector store
// değiştirilebilir, agent'ın geri kalanı aynı kalır.
//
// Kullanım: npx tsx 10-rag-retrieval-agent.ts

const baseUrl = "http://localhost:11434";

// --- Sources + Document Loaders + Documents ---
// Sources: bilginin durduğu yer (Google Drive, Slack, Notion, PDF, web sayfası...).
// Document Loaders: kaynağı okuyup metne çeviren parça (örn. PDFLoader).
// Documents: loader'ın çıktısı; metin + metadata (kaynak, sayfa no...).
// Bu örnekte kaynak, kodun içindeki bir metin; loader gerekmiyor.
// Metin uydurmadır: modelin önceden bilemeyeceği bilgiler olsun diye.
const handbook = `
Pati Kafe hafta içi 08:00-20:00, hafta sonu 10:00-22:00 saatleri arasında açıktır. Pazartesi günleri kapalıdır.

Kafede 6 kedi yaşar: Pamuk, Duman, Tarçın, Zeytin, Fıstık ve Karamel. Kedilere dışarıdan yiyecek vermek yasaktır.

Köpekler ve diğer evcil hayvanlar kafeye alınmaz, çünkü kafedeki kedileri strese sokar.

Giriş ücreti kişi başı 150 TL'dir ve bir içecek dahildir. 12 yaş altı çocuklar yetişkin eşliğinde ücretsiz girer.

Kafedeki kedileri sahiplenmek isteyenler başvuru formu doldurur. Başvurular 7 gün içinde değerlendirilir ve ev ziyareti yapılır.
`;

// --- Split into chunks ---
// Uzun belge küçük parçalara bölünür; arama bu parçalar üzerinden yapılır.
// Burada her paragraf bir parça. Gerçek uygulamada genelde
// RecursiveCharacterTextSplitter (@langchain/textsplitters) ile
// belirli uzunlukta ve biraz örtüşen parçalar oluşturulur.
const chunks = handbook
    .split(/\n\s*\n/)
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text, i) => new Document({ pageContent: text, metadata: { source: `kural-${i + 1}` } }));

// --- Turn into embeddings ---
// Embedding: metnin anlamını temsil eden sayı dizisi (vektör).
// Anlamca yakın metinlerin vektörleri de birbirine yakındır.
// bge-m3: metni vektöre çeviren model (sohbet modeli değil). Türkçeyi de destekler.
const embeddings = new OllamaEmbeddings({ model: "bge-m3", baseUrl });
const vectors = await embeddings.embedDocuments(chunks.map((c) => c.pageContent));

// --- Vector Store ---
// Basit bir bellek içi vector store: her parça vektörüyle birlikte saklanır.
// Gerçek uygulamada Chroma, Pinecone, pgvector gibi bir veritabanı kullanılır.
const vectorStore = chunks.map((doc, i) => ({ doc, vector: vectors[i] }));
console.log(`Hazırlık bitti: ${chunks.length} parça, her biri ${vectors[0].length} boyutlu vektör.`);

// İki vektörün anlamca ne kadar yakın olduğunu ölçer (1 = aynı yön).
function cosineSimilarity(a: number[], b: number[]) {
    let dot = 0, normA = 0, normB = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        normA += a[i] * a[i];
        normB += b[i] * b[i];
    }
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// --- User Query -> Query embedding -> Retriever ---
// Soru, belgelerle aynı embedding modeliyle vektöre çevrilir (Query embedding).
// Retriever, Vector Store'da soruya en yakın k parçayı bulur.
async function retrieve(query: string, k = 2) {
    const queryVector = await embeddings.embedQuery(query); // Query embedding
    return vectorStore
        .map(({ doc, vector }) => ({ doc, score: cosineSimilarity(queryVector, vector) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, k);
}

// Retriever agent'a tool olarak verilir. User Query'yi model yeniden yazabilir:
// "Cumartesi kaçta açılıyorsunuz?" -> "hafta sonu açılış saati".
const searchHandbook = tool(
    async ({ query }) => {
        const results = await retrieve(query);
        console.log(`  (arama: "${query}")`);
        for (const { doc, score } of results) {
            console.log(`    ${score.toFixed(3)}  [${doc.metadata.source}] ${doc.pageContent.slice(0, 60)}...`);
        }
        return results.map(({ doc }) => `[${doc.metadata.source}] ${doc.pageContent}`).join("\n\n");
    },
    {
        name: "search_handbook",
        description: "Pati Kafe'nin çalışma saatleri, kedileri, kuralları, fiyatları ve sahiplendirme süreci hakkında bilgi arar",
        schema: z.object({ query: z.string().describe("Aranacak konu, örn. 'hafta sonu açılış saati'") }),
    },
);

// --- LLM uses retrieved info -> Answer ---
// Model, Retriever'ın getirdiği parçaları okuyup cevabı yazar.
const agent = createAgent({
    model: new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0 }),
    tools: [searchHandbook],
    systemPrompt:
        "Sen Pati Kafe'nin asistanısın. Türkçe ve en fazla 2 cümleyle cevap ver. " +
        "Kafeyle ilgili her soruda önce search_handbook ile ara ve yalnızca bulduğun bilgiyi kullan. " +
        "Cevabın sonunda kaynağı köşeli parantezle yaz, örn. [kural-1]. " +
        "Aradığın bilgi bulunan parçalarda yoksa uydurma, 'Bu konuda bilgim yok.' de.",
});

for (const question of [
    "Cumartesi kaçta açılıyorsunuz?",
    "Köpeğimi yanımda getirebilir miyim?",
    "8 yaşındaki oğlumla gelirsem toplam ne öderim?",
    "Wi-fi şifresi nedir?", // belgede yok
]) {
    console.log(`\nSoru : ${question}`);
    const response = await agent.invoke({ messages: [{ role: "user", content: question }] });
    console.log(`Cevap: ${response.messages[response.messages.length - 1].content}`);
}
