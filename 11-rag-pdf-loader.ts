import "dotenv/config";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { createAgent, tool } from "langchain";
import { z } from "zod";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";

// 10'daki RAG pipeline'ı, bu sefer kaynak bir PDF dosyası:
//
//   Sources (PDF) -> Document Loaders (PDFLoader) -> Documents (her sayfa bir Document)
//     -> Split into chunks (RecursiveCharacterTextSplitter) -> Turn into embeddings (bge-m3)
//     -> Vector Store -> Retriever (tool) -> LLM uses retrieved info -> Answer
//
// 10'dan farkı yalnızca ilk iki adım: metin koddan değil PDF'ten geliyor ve
// parçalara hazır bir splitter ile bölünüyor. Geri kalan pipeline aynı;
// RAG'deki "her parça modülerdir" fikri bu demek.
//
// Gerekli paketler: npm install --legacy-peer-deps @langchain/community pdf-parse @langchain/textsplitters @langchain/classic
//
// Kullanım:
//   npx tsx 11-rag-pdf-loader.ts                 -> örnek PDF (data/pati-kafe-el-kitabi.pdf)
//   npx tsx 11-rag-pdf-loader.ts dosyam.pdf      -> kendi PDF'in (sorular örnek PDF'e göre yazıldı)

const baseUrl = "http://localhost:11434";
const pdfPath = process.argv[2] ?? "data/pati-kafe-el-kitabi.pdf";

// --- Document Loaders -> Documents ---
// PDFLoader PDF'i okur ve varsayılan olarak her sayfayı ayrı bir Document yapar.
// metadata.loc.pageNumber: sayfa numarası (kaynak göstermek için kullanılır).
// Tüm PDF'i tek Document yapmak için: new PDFLoader(pdfPath, { splitPages: false })
const loader = new PDFLoader(pdfPath);
const pages = await loader.load();
console.log(`PDF okundu: ${pdfPath} (${pages.length} sayfa)`);

// --- Split into chunks ---
// chunkSize: bir parçanın en fazla karakter sayısı.
// chunkOverlap: art arda parçaların ortak karakter sayısı; bir cümle iki parçaya
// bölünürse bağlamı kaybolmasın diye.
// Önce paragraflardan, olmazsa satırlardan, sonra cümlelerden bölmeye çalışır.
// Her parça, geldiği sayfanın metadata'sını (sayfa numarası) korur.
const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 400, chunkOverlap: 50 });
const chunks = await splitter.splitDocuments(pages);
console.log(`${chunks.length} parçaya bölündü.`);

// --- Turn into embeddings + Vector Store ---
// MemoryVectorStore: LangChain'in bellek içi vektör store'u. 10'da elle yazdığımız
// store + cosineSimilarity + retrieve kısmını tek sınıfta yapar.
// fromDocuments: her parçanın embedding'ini hesaplar (bge-m3) ve parçayla birlikte saklar.
// Veriler RAM'de tutulur, program kapanınca silinir. Kalıcılık/ölçek için
// Chroma, FAISS, pgvector, Qdrant gibi store'lar aynı arayüzle kullanılabilir.
const embeddings = new OllamaEmbeddings({ model: "bge-m3", baseUrl });
const vectorStore = await MemoryVectorStore.fromDocuments(chunks, embeddings);

// --- User Query -> Query embedding -> Retriever ---
// similaritySearchWithScore: sorgunun embedding'ini hesaplar, cosine similarity ile
// tüm parçalarla karşılaştırır ve en benzer k tanesini [Document, score][] olarak döndürür.
// Standart retriever olarak da kullanılabilir: vectorStore.asRetriever({ k: 3 })
async function retrieve(query: string, k = 3) {
    const results = await vectorStore.similaritySearchWithScore(query, k);
    return results.map(([doc, score]) => ({ doc, score }));
}

const searchPdf = tool(
    async ({ query }) => {
        const results = await retrieve(query);
        console.log(`  (arama: "${query}")`);
        const found = results.map(({ doc, score }) => {
            const page = doc.metadata.loc?.pageNumber;
            const preview = doc.pageContent.replace(/\s+/g, " ").slice(0, 60);
            console.log(`    ${score.toFixed(3)}  [sayfa ${page}] ${preview}...`);
            return `[sayfa ${page}] ${doc.pageContent}`;
        });
        return found.join("\n\n");
    },
    {
        name: "search_pdf",
        description: "Yüklenen PDF belgesinde (Pati Kafe el kitabı) bilgi arar",
        schema: z.object({ query: z.string().describe("Aranacak konu") }),
    },
);

// --- LLM uses retrieved info -> Answer ---
const agent = createAgent({
    model: new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0 }),
    tools: [searchPdf],
    systemPrompt:
        "Türkçe ve en fazla 2 cümleyle cevap ver. Her soruda önce search_pdf ile ara ve " +
        "yalnızca bulduğun bilgiyi kullan. Cevabın sonunda sayfa numarasını yaz, örn. [sayfa 2]. " +
        "Bilgi bulunan parçalarda yoksa uydurma, 'Bu bilgi belgede yok.' de.",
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
