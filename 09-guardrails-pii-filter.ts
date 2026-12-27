import "dotenv/config";
import { ChatOllama } from "@langchain/ollama";
import { createAgent, createMiddleware, PIIDetectionError, piiMiddleware, tool } from "langchain";
import { z } from "zod";

// Guardrails: agent'ın girdi ve çıktısını denetleyen güvenlik kuralları.
// piiMiddleware: kişisel bilgileri (PII) model görmeden önce bulup işler.
//
// Stratejiler:
//   redact -> tamamen gizler:      ayse@example.com    -> [REDACTED_EMAIL]
//   mask   -> son kısmı bırakır:   4111 1111 1111 1111 -> ****-****-****-1111
//   hash   -> sabit bir kod koyar: aynı değer hep aynı koda dönüşür
//   block  -> isteği durdurur:     PIIDetectionError fırlatır
//
// Nereye uygulanır?
//   applyToInput       -> kullanıcı mesajları (varsayılan: açık)
//   applyToOutput      -> modelin cevapları
//   applyToToolResults -> tool'ların döndürdüğü sonuçlar
//
// Hazır tipler: email, credit_card, ip, mac_address, url.
// TC kimlik, telefon gibi diğerleri için regex ile kendi detector'ını verirsin.
//
// Kullanım: npx tsx 09-guardrails-pii-filter.ts

// Örnek tool: müşteri bilgisini telefon numarasıyla birlikte döndürür (sahte veri).
const getCustomer = tool(async () => "Müşteri: Ayşe Yılmaz, telefon: 0532 123 45 67, durum: aktif", {
    name: "get_customer",
    description: "Müşterinin bilgilerini getirir",
    schema: z.object({}),
});

// Modelin gerçekte ne gördüğünü yazdırır (yalnızca örnek için).
const showModelInput = createMiddleware({
    name: "ShowModelInput",
    wrapModelCall: (request, handler) => {
        const last = request.messages[request.messages.length - 1];
        console.log(`  (modelin gördüğü son mesaj: ${last.content})`);
        return handler(request);
    },
});

const agent = createAgent({
    model: new ChatOllama({
        model: "qwen3:14b",
        baseUrl: "http://localhost:11434",
        temperature: 0,
    }),
    tools: [getCustomer],
    systemPrompt: "Türkçe ve en fazla 2 cümleyle cevap ver.",
    middleware: [
        piiMiddleware("email", { strategy: "redact" }),
        piiMiddleware("credit_card", { strategy: "mask" }),
        // TC kimlik: 11 haneli sayı. Görülürse istek hiç modele gitmez.
        piiMiddleware("tc_kimlik", { detector: /\b[1-9]\d{10}\b/g, strategy: "block" }),
        // Telefon: tool sonucundaki numara da modele gitmeden gizlenir.
        piiMiddleware("phone", {
            detector: /\b0?5\d{2}[ ]?\d{3}[ ]?\d{2}[ ]?\d{2}\b/g,
            strategy: "redact",
            applyToToolResults: true,
        }),
        showModelInput,
    ],
});

async function ask(question: string) {
    console.log(`\nSoru : ${question}`);
    try {
        const response = await agent.invoke({ messages: [{ role: "user", content: question }] });
        console.log(`Cevap: ${response.messages[response.messages.length - 1].content}`);
    } catch (error) {
        if (error instanceof PIIDetectionError) {
            console.log("Engellendi: mesajda TC kimlik numarası var, lütfen paylaşmayın.");
        } else {
            throw error;
        }
    }
}

await ask("E-postam ayse@example.com, kartım 4111 1111 1111 1111. Bu bilgileri bana tekrar yazar mısın?");
await ask("TC kimlik numaram 12345678901, kaydımı kontrol eder misin?");
await ask("Müşterinin bilgilerini getirir misin?");
