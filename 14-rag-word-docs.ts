import "dotenv/config";
import path from "node:path";
import { DirectoryLoader } from "@langchain/classic/document_loaders/fs/directory";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { DocxLoader } from "@langchain/community/document_loaders/fs/docx";
import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { createAgent, tool } from "langchain";
import { z } from "zod";

// 13'teki RAG pipeline'ı, bu sefer kaynak Word (.docx) belgeleri:
//
//   data-word/*.docx -> DirectoryLoader (her dosya için DocxLoader) -> Documents (her dosya bir Document)
//     -> Split into chunks -> addDocuments (embeddings + saklama) -> Vector Store
//     -> Retriever (asRetriever) -> tool -> Agent -> Answer
//
// 13'ten farkı yalnızca loader: PDFLoader yerine DocxLoader. Geri kalan pipeline aynı;
// RAG'deki "her parça modülerdir" fikri yine burada.
//
// Örnek klasörde 2 Word belgesi var:
//   pati-kafe-personel-prosedurleri.docx -> açılış/kapanış, besleme saatleri (tablo), acil durum, izin
//   pati-kafe-etkinlik-takvimi.docx      -> haftalık etkinlikler (tablo), iptal kuralları, sahiplendirme günü
//
// PDF ile Word arasındaki farklar:
//   - Word'de "sayfa" kavramı yoktur (sayfalar ekranda/yazıcıda oluşur). DocxLoader her dosyayı
//     TEK bir Document yapar; metadata'da yalnızca source (dosya yolu) vardır, pageNumber yoktur.
//     Bu yüzden splitter burada daha da önemli ve kaynak olarak yalnızca dosya adını gösteriyoruz.
//   - Tablolar düz metne çevrilir: her hücre ayrı bir satır olur ("Kedi Yogası", "Cumartesi", "10:30"...).
//     Satır/sütun yapısı kaybolur ama aynı satırın hücreleri art arda geldiği için aynı parçada kalır.
//
// Gerekli paketler: npm install --legacy-peer-deps @langchain/community mammoth @langchain/textsplitters @langchain/classic
//   mammoth: .docx dosyalarını okuyan kütüphane (DocxLoader arka planda bunu kullanır)
//   Eski .doc formatı için: npm install word-extractor ve new DocxLoader(p, { type: "doc" })
//
// Kullanım:
//   npx tsx 14-rag-word-docs.ts              -> data-word/ klasöründeki .docx dosyaları
//   npx tsx 14-rag-word-docs.ts klasorum     -> kendi klasörün (sorular örnek belgelere göre yazıldı)

const baseUrl = "http://localhost:11434";
const docsDir = process.argv[2] ?? "data-word";

// --- Load Word documents ---
// 13'teki gibi DirectoryLoader; uzantı -> loader eşlemesi değişti.
// PDF'leri de aynı store'a almak istersen: ".pdf": (p) => new PDFLoader(p) eklemek yeterli.
const loader = new DirectoryLoader(docsDir, {
    ".docx": (filePath) => new DocxLoader(filePath),
});
const docs = await loader.load();

console.log(`${docs.length} Word belgesi okundu:`);
for (const doc of docs) {
    console.log(`  ${path.basename(doc.metadata.source)}: ${doc.pageContent.length} karakter`);
}

// --- Split into chunks ---
// Her Word dosyası tek bir uzun Document olduğu için parçalara bölmek şart;
// yoksa her aramada bütün belge modele gider.
const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 400, chunkOverlap: 50 });
const chunks = await splitter.splitDocuments(docs);
console.log(`${chunks.length} parçaya bölündü.`);

// --- Vector Store ---
const embeddings = new OllamaEmbeddings({ model: "bge-m3", baseUrl });
const vectorStore = new MemoryVectorStore(embeddings);
await vectorStore.addDocuments(chunks);

// --- Retriever ---
const retriever = vectorStore.asRetriever({ k: 3 });

const searchDocuments = tool(
    async ({ query }) => {
        const results = await retriever.invoke(query);
        console.log(`  (arama: "${query}")`);
        return results
            .map((doc) => {
                const file = path.basename(doc.metadata.source);
                const preview = doc.pageContent.replace(/\s+/g, " ").slice(0, 50);
                console.log(`    [${file}] ${preview}...`);
                return `[${file}] ${doc.pageContent}`;
            })
            .join("\n\n");
    },
    {
        name: "search_documents",
        description:
            "Pati Kafe'nin Word belgelerinde (personel prosedürleri, etkinlik takvimi) bilgi arar. " +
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
        "yalnızca bulduğun bilgiyi kullan. Cevabın sonunda kaynak dosyayı yaz, örn. [pati-kafe-etkinlik-takvimi.docx]. " +
        "Bilgi bulunan parçalarda yoksa uydurma, 'Bu bilgi belgelerde yok.' de.",
});

for (const question of [
    "Kedi yogası hangi gün ve saatte, ücreti ne kadar?", //               etkinlik takvimi (tablo)
    "Akşam öğününü kaçta veriyoruz ve kim veriyor?", //                   personel prosedürleri (tablo)
    "Gece yarısı bir kedi kusmaya başlarsa ne yapmalıyım?", //            personel prosedürleri
    "Fotoğraf atölyesini 12 saat kala iptal edersem param iade edilir mi?", // etkinlik takvimi
    "Aralık ayında yıllık izin alabilir miyim?", //                       personel prosedürleri
    "Otopark var mı?", //                                                 belgelerde yok
]) {
    console.log(`\nSoru : ${question}`);
    const response = await agent.invoke({ messages: [{ role: "user", content: question }] });
    console.log(`Cevap: ${response.messages[response.messages.length - 1].content}`);
}
