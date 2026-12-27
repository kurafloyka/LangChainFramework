import "dotenv/config";
import path from "node:path";
import { DirectoryLoader } from "@langchain/classic/document_loaders/fs/directory";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { DocxLoader } from "@langchain/community/document_loaders/fs/docx";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { MCPAdapter } from "@langchain/mcp-adapters";
import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { AIMessage, createAgent, createMiddleware, HumanMessage, ToolMessage, tool } from "langchain";
import { z } from "zod";

// End-to-End Agentic RAG: MCP tools + LangChain tools
//
// Şimdiye kadarki parçaları tek bir agent'ta birleştiriyoruz:
//   - 13: birden çok PDF   -> vector store
//   - 14: Word belgeleri   -> aynı vector store
//   - 15: MCP server'daki rezervasyon ve tarih tool'ları
//   + yeni: hesaplama için yerel bir LangChain tool'u
//
//   Kullanıcı sorusu
//        |
//      Agent (qwen3:14b) -- hangi tool'u, hangi sırayla çağıracağına kendisi karar verir
//        |
//        +-- search_documents   (LangChain tool, RAG)  -> fiyatlar, kurallar, etkinlik saatleri
//        +-- calculate_total    (LangChain tool)       -> indirimli toplam tutar
//        +-- next_weekday, check_availability, create_reservation ... (MCP tool'ları)
//
// "Agentic" RAG: arama, agent'ın kullanabileceği tool'lardan sadece biri. Agent bir soruda
// önce belgede arar, bulduğu fiyatla hesap yapar, sonra MCP üzerinden rezervasyon oluşturur.
// 12'deki 2-Step RAG'de arama her zaman tek ve sabit bir adımdı; burada agent gerektiği kadar
// arama yapar ve sonuçlara göre başka tool'lar çağırır.
//
// Agent açısından tool'un nereden geldiği önemli değildir: kodda tool(...) ile yazılan da,
// MCP server'dan gelen de aynı listede, aynı şekilde kullanılır.
//
// Gerekli paketler: 13, 14 ve 15'tekilerin hepsi
//   npm install --legacy-peer-deps @langchain/community pdf-parse mammoth @langchain/textsplitters \
//     @langchain/classic @langchain/mcp-adapters @modelcontextprotocol/sdk
//
// Kullanım: npx tsx 16-agentic-rag-mcp-langchain-tools.ts

const baseUrl = "http://localhost:11434";

// ==================== 1. Indexing: PDF + Word -> Vector Store ====================
// Her klasör için ayrı DirectoryLoader; sonuçlar tek listede birleşir.
const pdfDocs = await new DirectoryLoader("data", { ".pdf": (p) => new PDFLoader(p) }).load();
const wordDocs = await new DirectoryLoader("data-word", { ".docx": (p) => new DocxLoader(p) }).load();
const docs = [...pdfDocs, ...wordDocs];
console.log(`${pdfDocs.length} PDF sayfası + ${wordDocs.length} Word belgesi okundu.`);

const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 400, chunkOverlap: 50 });
const chunks = await splitter.splitDocuments(docs);

const embeddings = new OllamaEmbeddings({ model: "bge-m3", baseUrl });
const vectorStore = new MemoryVectorStore(embeddings);
await vectorStore.addDocuments(chunks);
console.log(`${chunks.length} parça vector store'a eklendi.`);

const retriever = vectorStore.asRetriever({ k: 4 });

// ==================== 2. LangChain tools ====================

// --- RAG tool ---
// Kaynak gösterimi: PDF'te [dosya, sayfa], Word'de sayfa olmadığı için yalnızca [dosya].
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
            "Pati Kafe belgelerinde arar: el kitabı (saatler, giriş ücreti, indirimler, kurallar, sahiplendirme), " +
            "menü, kedi profilleri, personel prosedürleri ve etkinlik takvimi (etkinlik gün/saat/ücret). " +
            "Fiyat, kural veya etkinlik bilgisi gereken her soruda kullan. Birden çok konu varsa her biri için ayrı ara.",
        schema: z.object({ query: z.string().describe("Aranacak konu") }),
    },
);

// --- Hesaplama tool'u ---
// Küçük modeller aritmetikte hata yapabilir; hesabı koda bırakmak daha güvenilir.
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
            "Kalemlerden toplam tutarı hesaplar. Fiyatları önce search_documents ile belgelerden bul; " +
            "ücretsiz olan kişiler için unitPrice 0 ver.",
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
    // Kapalı olmazsa tool adları "pati-kafe_next_weekday" olur; system prompt'taki adlarla eşleşsin diye kapalı.
    prefixToolNameWithServerName: false,
});
const mcpTools = await mcp.listTools();
console.log(`MCP tool'ları: ${mcpTools.map((t) => t.name).join(", ")}`);

// ==================== 4. Agent: tüm tool'lar bir arada ====================
const tools = [searchDocuments, calculateTotal, ...mcpTools];
const toolSource = (name: string) => (mcpTools.some((t) => t.name === name) ? "MCP" : "LangChain");

// --- Doğrulama middleware'i ---
// Küçük modeller bazen bir işi yaptığını SÖYLER ama ilgili tool'u ÇAĞIRMAZ, örneğin:
//   "Rezervasyonunuz oluşturuldu" -> oysa create_reservation hiç çağrılmamış
//   "get_today'i çağırıyorum"     -> tool çağrısı yok, sadece metin
// Bu, prompt ile tam önlenemez; kod tarafında kontrol etmek gerekir.
//
// afterModel: her model cevabından SONRA çalışır. Model son cevabını verdiğinde (tool çağrısı
// yoksa) cevabı bu turdaki gerçek tool sonuçlarıyla karşılaştırırız. Tutarsızlık varsa
// modele bir düzeltme mesajı ekleyip jumpTo: "model" ile modeli tekrar çalıştırırız.
// canJumpTo: ["model"] -> bu hook'un agent'ı model adımına geri döndürmesine izin verir.
const MAX_CORRECTIONS = 2;
const CORRECTION_PREFIX = "[Otomatik kontrol]";

const verifyAnswerMiddleware = createMiddleware({
    name: "VerifyAnswer",
    afterModel: {
        canJumpTo: ["model"],
        hook: (state) => {
            const last = state.messages[state.messages.length - 1];
            if (!AIMessage.isInstance(last) || (last.tool_calls?.length ?? 0) > 0) return; // tool çağırıyorsa devam

            // Bu tur = son gerçek kullanıcı sorusundan sonraki mesajlar
            const turnStart = state.messages.findLastIndex(
                (m) => HumanMessage.isInstance(m) && !m.text.startsWith(CORRECTION_PREFIX),
            );
            const turn = state.messages.slice(turnStart + 1);
            const corrections = turn.filter((m) => HumanMessage.isInstance(m) && m.text.startsWith(CORRECTION_PREFIX));
            if (corrections.length >= MAX_CORRECTIONS) return; // sonsuz döngüye girmesin

            const toolResults = turn.filter(ToolMessage.isInstance);
            const answer = last.text;
            const problems: string[] = [];

            // Kontrol 1: rezervasyon yapıldı deniyor ama başarılı bir create_reservation sonucu yok
            const claimsReservation = /rezervasyon\w*[^.]*(oluşturuldu|yapıldı|tamamlandı|alındı)/i.test(answer);
            const reservationMade = toolResults.some((m) => m.name === "create_reservation" && m.text.includes("Kod:"));
            if (claimsReservation && !reservationMade) {
                problems.push(
                    "Rezervasyonun yapıldığını söyledin ama create_reservation çağrılmadı veya başarısız oldu. " +
                        "Rezervasyon isteniyorsa create_reservation'ı şimdi çağır; yapılamıyorsa nedenini söyle.",
                );
            }

            // Kontrol 2: calculate_total çağrıldı ama bulunan toplam cevapta yok
            for (const m of toolResults.filter((t) => t.name === "calculate_total")) {
                const total = m.text.match(/TOPLAM: ([\d.]+) TL/)?.[1];
                if (total && !answer.includes(total)) {
                    problems.push(`calculate_total toplamı ${total} TL buldu ama cevabında bu tutar yok. Tutarı cevaba ekle.`);
                }
            }

            // Kontrol 3: cevapta bir tool'un adı geçiyor ama o tool bu turda hiç çağrılmamış
            for (const t of tools) {
                if (answer.includes(t.name) && !toolResults.some((m) => m.name === t.name)) {
                    problems.push(`${t.name}'i çağıracağını yazdın ama çağırmadın. Metin yazmak yerine tool'u gerçekten çağır.`);
                }
            }

            if (problems.length === 0) return;
            console.log(`  !! kontrol: ${problems.length} sorun bulundu, model tekrar çalıştırılıyor`);
            for (const p of problems) console.log(`     - ${p}`);
            return {
                messages: [new HumanMessage(`${CORRECTION_PREFIX} ${problems.join(" ")}`)],
                jumpTo: "model",
            };
        },
    },
});

const agent = createAgent({
    // think: false -> qwen3'ün her adımda uzun "düşünme" metni üretmesini kapatır.
    // Çok adımlı tool çağrılarında agent'ı belirgin şekilde hızlandırır; açıkken bazı
    // sorularda dakikalarca takılabiliyordu.
    model: new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0, think: false }),
    tools,
    systemPrompt:
        "Sen Pati Kafe'nin asistanısın. Türkçe ve kısa cevap ver.\n" +
        "Kurallar:\n" +
        "1. Fiyat, kural, etkinlik veya kedi bilgisini ASLA tahmin etme; her zaman önce search_documents ile ara.\n" +
        "2. Tutar hesabını kendin yapma; calculate_total kullan.\n" +
        "3. 'Önümüzdeki cumartesi' gibi ifadeleri next_weekday ile tarihe çevir ve sonucunu bekle.\n" +
        "4. Rezervasyondan önce check_availability ile yer olduğunu kontrol et; etkinlik varsa adını not olarak ekle.\n" +
        "5. Cevabın sonunda belge kaynaklarını yaz, örn. [pati-kafe-etkinlik-takvimi.docx].",
    middleware: [verifyAnswerMiddleware],
});

try {
    for (const question of [
        // RAG (Word: etkinlik saati/ücreti) + hesaplama + MCP (tarih, yer, rezervasyon)
        "Önümüzdeki cumartesi kedi yogasına 2 kişi katılmak istiyoruz. Saat kaçta ve toplam ne kadar öderiz? " +
            "Yer varsa Mehmet Demir adına rezervasyon yap.",
        // RAG (PDF: giriş ücreti, öğrenci indirimi, çocuk ücretsiz) + hesaplama + MCP
        "Önümüzdeki pazar bir öğrenci, bir yetişkin ve 8 yaşında bir çocuk olarak geleceğiz. " +
            "Giriş ücreti toplam ne tutar? Saat 14:00 için Zeynep Kaya adına rezervasyon yap.",
        // RAG (PDF: pazartesi kapalı) + MCP (kafe kapalı hatası)
        "Önümüzdeki pazartesi 3 kişilik rezervasyon yapabilir misiniz?",
        // Sadece RAG (PDF: kedi profilleri + el kitabı)
        "Fıstık'ı sahiplenmek istiyorum, mümkün mü?",
    ]) {
        console.log(`\n${"=".repeat(70)}\nSoru : ${question}`);
        const response = await agent.invoke({ messages: [{ role: "user", content: question }] });

        // Agent'ın izlediği yol: hangi tool, hangi kaynaktan, hangi argümanlarla
        for (const msg of response.messages) {
            if (AIMessage.isInstance(msg)) {
                for (const call of msg.tool_calls ?? []) {
                    console.log(`  -> [${toolSource(call.name)}] ${call.name}(${JSON.stringify(call.args)})`);
                }
            }
        }
        console.log(`Cevap: ${response.messages[response.messages.length - 1].content}`);
    }
} finally {
    await mcp.close();
}
