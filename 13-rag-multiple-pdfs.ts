import "dotenv/config";
import path from "node:path";
import { DirectoryLoader } from "@langchain/classic/document_loaders/fs/directory";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { createAgent, tool } from "langchain";
import { z } from "zod";

// 11'de tek bir PDF vardı. Burada bir klasördeki TÜM PDF'leri tek bir vector store'a
// yüklüyor ve agent'ın hepsinde birden arama yapmasını sağlıyoruz:
//
//   data/*.pdf -> DirectoryLoader (her PDF için PDFLoader) -> Documents (her sayfa bir Document)
//     -> Split into chunks -> addDocuments (embeddings + saklama) -> tek Vector Store
//     -> Retriever (asRetriever) -> tool -> Agent -> Answer
//
// Örnek klasörde 3 PDF var:
//   pati-kafe-el-kitabi.pdf       -> çalışma saatleri, fiyatlar, kurallar, sahiplendirme
//   pati-kafe-menu.pdf            -> içecekler, tatlılar, alerjen bilgisi
//   pati-kafe-kedi-profilleri.pdf -> her kedinin yaşı, karakteri, sahiplendirme durumu
//
// Birden çok belgede önemli olan: her parçanın HANGİ dosyadan geldiğini bilmek.
// Loader bunu metadata.source'a yazar; cevapta kaynak olarak [dosya, sayfa] gösteririz.
//
// Gerekli paketler: 11'dekilerle aynı (@langchain/community pdf-parse @langchain/textsplitters @langchain/classic)
//
// Kullanım:
//   npx tsx 13-rag-multiple-pdfs.ts              -> data/ klasöründeki PDF'ler
//   npx tsx 13-rag-multiple-pdfs.ts klasorum     -> kendi klasörün (sorular örnek PDF'lere göre yazıldı)

const baseUrl = "http://localhost:11434";
const pdfDir = process.argv[2] ?? "data";

// --- Load Multiple PDFs ---
// DirectoryLoader klasörü gezer ve uzantıya göre doğru loader'ı seçer.
// { ".pdf": ... } -> klasördeki her .pdf dosyası için yeni bir PDFLoader oluşturulur.
// Başka türler de eklenebilir, örn. ".txt": (p) => new TextLoader(p)
// Alt klasörler de varsayılan olarak taranır (recursive).
//
// Her Document'ın metadata'sında:
//   source          -> dosyanın yolu (data/pati-kafe-menu.pdf)
//   loc.pageNumber  -> sayfa numarası
const loader = new DirectoryLoader(pdfDir, {
    ".pdf": (filePath) => new PDFLoader(filePath),
});
const pages = await loader.load();

// Hangi dosyadan kaç sayfa geldi?
const pagesPerFile = new Map<string, number>();
for (const page of pages) {
    const file = path.basename(page.metadata.source);
    pagesPerFile.set(file, (pagesPerFile.get(file) ?? 0) + 1);
}
console.log(`${pagesPerFile.size} PDF okundu (${pages.length} sayfa):`);
for (const [file, count] of pagesPerFile) console.log(`  ${file}: ${count} sayfa`);

// --- Split into chunks ---
// Parçalar, geldikleri sayfanın metadata'sını (source + pageNumber) korur.
const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 400, chunkOverlap: 50 });
const chunks = await splitter.splitDocuments(pages);
console.log(`${chunks.length} parçaya bölündü.`);

// --- Vector Store ---
// Tüm PDF'lerin parçaları AYNI store'a eklenir; arama hepsinde birden yapılır.
// Yeni bir PDF gelirse yeniden oluşturmaya gerek yok, aynı store'a eklenebilir:
//   await vectorStore.addDocuments(await splitter.splitDocuments(await new PDFLoader("yeni.pdf").load()));
const embeddings = new OllamaEmbeddings({ model: "bge-m3", baseUrl });
const vectorStore = new MemoryVectorStore(embeddings);
await vectorStore.addDocuments(chunks);

// --- Retriever ---
// asRetriever: vector store'u LangChain'in standart Retriever arayüzüne çevirir.
// retriever.invoke(query) -> en benzer k Document. Aynı retriever başka store'larla
// (Chroma, pgvector...) da aynı şekilde çalışır; LangChain RAG entegrasyonunun özü bu.
const retriever = vectorStore.asRetriever({ k: 4 });

const searchDocuments = tool(
    async ({ query }) => {
        const docs = await retriever.invoke(query);
        console.log(`  (arama: "${query}")`);
        return docs
            .map((doc) => {
                const file = path.basename(doc.metadata.source);
                const page = doc.metadata.loc?.pageNumber;
                const preview = doc.pageContent.replace(/\s+/g, " ").slice(0, 50);
                console.log(`    [${file}, sayfa ${page}] ${preview}...`);
                return `[${file}, sayfa ${page}] ${doc.pageContent}`;
            })
            .join("\n\n");
    },
    {
        name: "search_documents",
        description:
            "Pati Kafe belgelerinde (el kitabı, menü, kedi profilleri) bilgi arar. " +
            "Soru birden çok konuyu içeriyorsa her konu için ayrı ara.",
        schema: z.object({ query: z.string().describe("Aranacak konu") }),
    },
);

// --- Agent with RAG ---
const agent = createAgent({
    model: new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0 }),
    tools: [searchDocuments],
    systemPrompt:
        "Türkçe ve en fazla 3 cümleyle cevap ver. Her soruda önce search_documents ile ara ve " +
        "yalnızca bulduğun bilgiyi kullan. Cevabın sonunda kaynakları yaz, örn. [pati-kafe-menu.pdf, sayfa 1]. " +
        "Bilgi bulunan parçalarda yoksa uydurma, 'Bu bilgi belgelerde yok.' de.",
});

for (const question of [
    "Latte kaç TL, yulaf sütü eklersem ne kadar tutar?", //       menü
    "Fıstık'ı şimdi sahiplenebilir miyim?", //                     kedi profilleri
    "Duman'a kafede satılan ödüllerden verebilir miyim?", //        kedi profilleri + el kitabı
    "Tarçın'ı sahiplenmek istiyorum, ücreti ne kadar ve süreç nasıl işliyor?", // kedi profilleri + el kitabı
    "Glutensiz tatlınız var mı?", //                               menü
    "Otopark var mı?", //                                          belgelerde yok
]) {
    console.log(`\nSoru : ${question}`);
    const response = await agent.invoke({ messages: [{ role: "user", content: question }] });
    console.log(`Cevap: ${response.messages[response.messages.length - 1].content}`);
}
