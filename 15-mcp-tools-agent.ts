import "dotenv/config";
import { MCPAdapter } from "@langchain/mcp-adapters";
import { ChatOllama } from "@langchain/ollama";
import { AIMessage, createAgent } from "langchain";

// MCP tool'larını LangChain'e entegre etmek ve agent'a vermek.
//
// Şimdiye kadar tool'ları hep kodun içinde tool(...) ile yazdık (02, 10-14).
// MCP ile tool'lar ayrı bir süreçte, ayrı bir "MCP server"da yaşar:
//
//   Agent (LangChain)  <->  MCPAdapter  <-- stdio / HTTP -->  MCP Server(lar)
//                                                                        (tool'lar burada)
//
// @langchain/mcp-adapters'daki MCPAdapter (eski adı MultiServerMCPClient, artık deprecated):
//   1. Tanımlanan server'lara bağlanır (stdio: alt süreç olarak başlatır, http: URL'ye bağlanır)
//   2. listTools() ile server'lardaki tool'ları listeler ve LangChain tool'una çevirir
//      (isim, açıklama ve input schema MCP'den gelir)
//   3. Agent bir tool çağırdığında çağrıyı ilgili server'a iletir, sonucu geri getirir
// Agent açısından MCP tool'u ile normal LangChain tool'u arasında hiçbir fark yoktur.
//
// Bu örnekteki server: mcp-servers/pati-kafe-mcp-server.ts (rezervasyon ve tarih tool'ları)
//
// Gerekli paketler: npm install --legacy-peer-deps @langchain/mcp-adapters @modelcontextprotocol/sdk
//
// Kullanım: npx tsx 15-mcp-tools-agent.ts

const baseUrl = "http://localhost:11434";

// --- MCP Adapter ---
// servers: bağlanılacak server'lar; anahtar server'ın adı.
// (Eski API: new MultiServerMCPClient({ mcpServers: {...} }) -> deprecated)
// Birden fazla server verilebilir; tüm tool'ları tek listede birleşir.
const client = new MCPAdapter({
    servers: {
        // stdio: client server'ı kendisi başlatır (npx tsx ...) ve stdin/stdout ile konuşur.
        "pati-kafe": {
            transport: "stdio",
            command: "npx",
            args: ["tsx", "mcp-servers/pati-kafe-mcp-server.ts"],
        },

        // Hazır (üçüncü parti) bir server eklemek de aynı şekilde, örn. dosya sistemi:
        // filesystem: {
        //     transport: "stdio",
        //     command: "npx",
        //     args: ["-y", "@modelcontextprotocol/server-filesystem", "./data"],
        // },

        // Uzaktaki bir server'a HTTP ile bağlanmak:
        // weather: { transport: "http", url: "http://localhost:3000/mcp" },
    },
    // true olursa tool adları "pati-kafe__create_reservation" gibi server adıyla başlar;
    // farklı server'larda aynı isimli tool varsa çakışmayı önler.
    prefixToolNameWithServerName: false,
});

// --- MCP tools -> LangChain tools ---
// listTools(): tüm server'ların tool'ları tek listede (eski adı getTools, deprecated).
// Yalnızca belirli server'lar için: listTools("pati-kafe")
// Server'a göre gruplu almak için: listToolsets() -> { "pati-kafe": [...] }
const tools = await client.listTools();
console.log(`MCP server'dan ${tools.length} tool yüklendi:`);
for (const t of tools) console.log(`  - ${t.name}: ${t.description}`);

// --- Agent with MCP tools ---
const agent = createAgent({
    // think: false -> qwen3'ün her adımda uzun "düşünme" metni üretmesini kapatır.
    // Çok adımlı tool çağrılarında agent'ı belirgin şekilde hızlandırır; açıkken bazı
    // sorularda dakikalarca takılabiliyordu.
    model: new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0, think: false }),
    tools, // MCP'den gelen tool'lar, normal tool'lar gibi verilir
    systemPrompt:
        "Sen Pati Kafe'nin rezervasyon asistanısın. Türkçe ve en fazla 2 cümleyle cevap ver. " +
        "Bir tool'u çağıracağını yazma, doğrudan çağır; tarih ve yer bilgisini her zaman tool'lardan al. " +
        "'Önümüzdeki cumartesi' gibi ifadeleri next_weekday ile tarihe çevir; tarihi kendin hesaplama " +
        "ve diğer tool'ları çağırmadan önce next_weekday'in sonucunu bekle. " +
        "Rezervasyon yapmadan önce check_availability ile yer olduğundan emin ol.",
});

try {
    for (const question of [
        "Bugün hangi gün?",
        "Önümüzdeki cumartesi 4 kişi için yer var mı?",
        "Ayşe Yılmaz adına önümüzdeki cumartesi saat 15:00'e 4 kişilik rezervasyon yap.",
        "Önümüzdeki cumartesi 10 kişilik bir grupla gelebilir miyiz?", // yer kalmadı
        "Önümüzdeki pazartesi 2 kişilik rezervasyon yapmak istiyorum.", // kafe kapalı
    ]) {
        console.log(`\nSoru : ${question}`);
        const response = await agent.invoke({ messages: [{ role: "user", content: question }] });

        // Hangi MCP tool'ları çağrıldı?
        for (const msg of response.messages) {
            if (AIMessage.isInstance(msg)) {
                for (const call of msg.tool_calls ?? []) {
                    console.log(`  (MCP tool: ${call.name}(${JSON.stringify(call.args)}))`);
                }
            }
        }
        console.log(`Cevap: ${response.messages[response.messages.length - 1].content}`);
    }
} finally {
    // Server alt süreçlerini kapatır; yoksa program kapanmaz.
    await client.close();
}
