import "dotenv/config";
import path from "node:path";
import { DirectoryLoader } from "@langchain/classic/document_loaders/fs/directory";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { DocxLoader } from "@langchain/community/document_loaders/fs/docx";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { MCPAdapter } from "@langchain/mcp-adapters";
import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { createAgent, humanInTheLoopMiddleware, tool } from "langchain";
import { z } from "zod";

// LangGraph Studio: agent'ı görsel bir arayüzde çalıştırmak ve izlemek
//
// Şimdiye kadarki dosyalar agent'ı oluşturup soruları kod içinde invoke() ile soruyordu.
// Bu dosya ise hiçbir şey ÇALIŞTIRMAZ: sadece agent'ı oluşturur ve `export` eder.
// Çalıştırmayı LangGraph CLI'ın dev sunucusu yapar; Studio da bu sunucuya bağlanır.
//
//   langgraph.json  --->  npx langgraphjs dev  --->  http://localhost:2024 (API)
//   (hangi dosya,          (dosyayı import eder,          |
//    hangi export)          agent'ı sunar)                v
//                                                    LangGraph Studio (tarayıcı)
//
// Studio'da görebileceklerin:
//   - Graph görünümü: model -> tools -> model döngüsü ve middleware node'ları
//   - Her adımdaki state: mesajlar, tool çağrıları ve tool sonuçları
//   - Thread'ler: konuşma geçmişi sunucuda saklanır, sohbete kaldığın yerden devam edersin
//   - Interrupt: aşağıdaki human-in-the-loop middleware'i rezervasyondan önce durur ve
//     Studio'da senden onay ister (approve / edit / reject)
//
// Önemli farklar:
//   - checkpointer VERMİYORUZ: dev sunucusu kendi kalıcılığını (persistence) ekler.
//     Kendi kodunda interrupt kullanırken checkpointer'ı senin vermen gerekir (bkz. 06).
//   - mcp.close() yok: sunucu açık kaldıkça MCP alt süreci de açık kalmalı.
//   - console.log çıktıları Studio'da değil, `npx langgraphjs dev` çalışan terminalde görünür.
//
// Kullanım:
//   1. Ollama çalışıyor olmalı (qwen3:14b ve bge-m3 modelleri yüklü)
//   2. npx langgraphjs dev
//   3. Tarayıcıda açılan Studio sayfasında (veya terminalde yazan "Studio UI" adresinde)
//      graph olarak "pati_kafe" seç ve bir mesaj yaz, örneğin:
//        "Bu cumartesi kedi yogası için 2 kişilik yer ayırt, adım Ayşe Yılmaz. Ne kadar öderim?"
//
// Not: Studio, smith.langchain.com üzerinde açılır ve ücretsiz bir LangSmith hesabıyla giriş
// ister. Agent'ın kendisi ve modeller yine tamamen yerelde (Ollama) çalışır.

const baseUrl = "http://localhost:11434";

// ==================== 1. Indexing (sunucu açılırken bir kez) ====================
// Dosya ESM olduğu için top-level await kullanılabilir; dev sunucusu, modül yüklenince
// (ve dosyayı her kaydettiğinde, hot reload ile) bu adımları yeniden çalıştırır.
const pdfDocs = await new DirectoryLoader("data", { ".pdf": (p) => new PDFLoader(p) }).load();
const wordDocs = await new DirectoryLoader("data-word", { ".docx": (p) => new DocxLoader(p) }).load();
const chunks = await new RecursiveCharacterTextSplitter({ chunkSize: 400, chunkOverlap: 50 }).splitDocuments([
    ...pdfDocs,
    ...wordDocs,
]);

const vectorStore = new MemoryVectorStore(new OllamaEmbeddings({ model: "bge-m3", baseUrl }));
await vectorStore.addDocuments(chunks);
const retriever = vectorStore.asRetriever({ k: 4 });
console.log(`[17] ${chunks.length} parça vector store'a eklendi.`);

// ==================== 2. LangChain tools ====================
const searchDocuments = tool(
    async ({ query }) => {
        const results = await retriever.invoke(query);
        return results
            .map((doc) => {
                const file = path.basename(doc.metadata.source);
                const page = doc.metadata.loc?.pageNumber;
                return `[${file}${page ? `, sayfa ${page}` : ""}] ${doc.pageContent}`;
            })
            .join("\n\n");
    },
    {
        name: "search_documents",
        description:
            "Pati Kafe belgelerinde arar: el kitabı (saatler, giriş ücreti, indirimler, kurallar), menü, " +
            "kedi profilleri, personel prosedürleri ve etkinlik takvimi. Fiyat, kural veya etkinlik bilgisi " +
            "gereken her soruda kullan. Birden çok konu varsa her biri için ayrı ara.",
        schema: z.object({ query: z.string().describe("Aranacak konu") }),
    },
);

const calculateTotal = tool(
    async ({ items }) => {
        let total = 0;
        const lines = items.map(({ label, unitPrice, quantity, discountPercent = 0 }) => {
            const lineTotal = unitPrice * quantity * (1 - discountPercent / 100);
            total += lineTotal;
            const discount = discountPercent ? `, %${discountPercent} indirim` : "";
            return `${label}: ${quantity} x ${unitPrice} TL${discount} = ${lineTotal} TL`;
        });
        return `${lines.join("\n")}\nTOPLAM: ${total} TL`;
    },
    {
        name: "calculate_total",
        description:
            "Kalemlerden toplam tutarı hesaplar. Fiyatları önce search_documents ile bul; ücretsiz kişiler için unitPrice 0 ver.",
        schema: z.object({
            items: z.array(
                z.object({
                    label: z.string().describe("Kalem adı, örn. 'Öğrenci girişi'"),
                    unitPrice: z.number().describe("Birim fiyat (TL)"),
                    quantity: z.number().int().positive().describe("Adet / kişi sayısı"),
                    discountPercent: z.number().min(0).max(100).optional().describe("İndirim yüzdesi, örn. 20"),
                }),
            ),
        }),
    },
);

// ==================== 3. MCP tools ====================
const mcp = new MCPAdapter({
    servers: {
        "pati-kafe": { transport: "stdio", command: "npx", args: ["tsx", "mcp-servers/pati-kafe-mcp-server.ts"] },
    },
    prefixToolNameWithServerName: false,
});
const mcpTools = await mcp.listTools();

// ==================== 4. Human-in-the-loop ====================
// create_reservation çağrılmadan ÖNCE agent durur (interrupt). Studio'da tool çağrısını ve
// argümanlarını görürsün; onaylarsan devam eder, düzenlersen değiştirilmiş argümanlarla çalışır,
// reddedersen tool çalışmaz ve model bunu bir tool sonucu olarak görür.
// Diğer tool'lar (arama, hesaplama, müsaitlik) onay beklemeden çalışır.
const approveReservations = humanInTheLoopMiddleware({
    interruptOn: {
        create_reservation: {
            allowedDecisions: ["approve", "edit", "reject"],
            description: "Rezervasyon oluşturulacak. Bilgileri kontrol et.",
        },
    },
});

// ==================== 5. Agent (export edilir, çalıştırılmaz) ====================
// langgraph.json'daki "./17-langgraph-studio-agent.ts:agent" bu export'u gösterir.
export const agent = createAgent({
    // think: false -> qwen3'ün uzun "düşünme" adımını kapatır (bkz. 15)
    model: new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0, think: false }),
    tools: [searchDocuments, calculateTotal, ...mcpTools],
    middleware: [approveReservations],
    systemPrompt: `Sen Pati Kafe'nin asistanısın. Türkçe, kısa ve net cevap ver.
1. Fiyat, kural ve etkinlik bilgilerini search_documents ile belgelerden al; tahmin etme.
2. Tarihleri her zaman get_today veya next_weekday ile öğren; next_weekday'in sonucunu bekle.
3. Toplam tutarı calculate_total ile hesapla ve sonucu cevabında yaz.
4. Rezervasyon için önce check_availability, sonra create_reservation çağır. Rezervasyon kodunu
   yalnızca create_reservation'ın döndürdüğü sonuçtan yaz.
5. Bir tool'u çağıracağını yazma, doğrudan çağır.`,
});
