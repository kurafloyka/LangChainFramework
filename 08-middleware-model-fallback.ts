import "dotenv/config";
import { MemorySaver } from "@langchain/langgraph";
import { ChatOllama } from "@langchain/ollama";
import {
    createAgent,
    createMiddleware,
    llmToolSelectorMiddleware,
    modelFallbackMiddleware,
    summarizationMiddleware,
    tool,
} from "langchain";
import { z } from "zod";

// 07'deki dynamic model selection + modelFallbackMiddleware
//
// modelFallbackMiddleware: seçilen model hata verirse (sunucu kapalı, model yok,
// limit aşıldı...) sıradaki yedek modeli dener. Hepsi başarısız olursa hata fırlatır.
//
// summarizationMiddleware: konuşma uzayınca eski mesajları bir özetle değiştirir.
// Böylece modele giden geçmiş küçülür ama önemli bilgiler (isimler vb.) kaybolmaz.
//
// llmToolSelectorMiddleware: agent'ta çok tool varsa, her soruda önce ayrı bir
// model soruya uygun tool'ları seçer; ana modele yalnızca onlar gönderilir.
// Böylece prompt kısalır ve model yanlış tool seçmeye daha az eğilimli olur.
//
// Bu örnekte büyük model bilerek yüklü olmayan bir model seçildi (qwen3:32b),
// böylece hata oluşur ve yedek model devreye girer.
//
// Kullanım: npx tsx 08-middleware-model-fallback.ts

const baseUrl = "http://localhost:11434";
const basicModel = new ChatOllama({ model: "gemma4:12b", baseUrl, temperature: 0 });
const advancedModel = new ChatOllama({ model: "qwen3:32b", baseUrl, temperature: 0 }); // yüklü değil
const fallbackModel = new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0 });

const MAX_MESSAGES_FOR_BASIC = 3;

// Örnek tool'lar: hepsi sabit/örnek değer döndürür, gerçek veri değildir.
const getWeather = tool(async ({ city }) => `${city} için hava güneşli, 22°C`, {
    name: "get_weather",
    description: "Verilen şehrin hava durumunu getirir",
    schema: z.object({ city: z.string() }),
});
const getTime = tool(async ({ city }) => `${city} için saat 14:30`, {
    name: "get_time",
    description: "Verilen şehirdeki saati getirir",
    schema: z.object({ city: z.string() }),
});
const getExchangeRate = tool(async ({ from, to }) => `1 ${from} = 35 ${to}`, {
    name: "get_exchange_rate",
    description: "İki para birimi arasındaki kuru getirir",
    schema: z.object({ from: z.string(), to: z.string() }),
});
const translate = tool(async ({ text, language }) => `[${language}] ${text}`, {
    name: "translate",
    description: "Metni verilen dile çevirir",
    schema: z.object({ text: z.string(), language: z.string() }),
});

// 07'deki ile aynı: konuşma uzunluğuna göre model seçer.
const dynamicModelSelection = createMiddleware({
    name: "DynamicModelSelection",
    wrapModelCall: (request, handler) => {
        const messageCount = request.messages.length;
        const model = messageCount > MAX_MESSAGES_FOR_BASIC ? advancedModel : basicModel;
        // request.tools: llmToolSelectorMiddleware'in bıraktığı tool'lar
        const toolNames = request.tools.map((t) => t.name).join(", ") || "yok";
        console.log(`  (seçilen: ${messageCount} mesaj -> ${model.model}; tool'lar: ${toolNames})`);
        return handler({ ...request, model });
    },
});

// Hafızada 6 mesaj VEYA 1000 token olunca eskileri özetlenir (hangisi önce gelirse),
// son 2 mesaj olduğu gibi kalır.
const summarization = summarizationMiddleware({
    // Summarization model: yalnızca özeti yazar, kullanıcıya cevap vermez.
    // Eski mesajları okuyup kısa bir özet üretir; özet, eski mesajların yerine
    // hafızaya konur. Cevabı yine dynamicModelSelection'ın seçtiği model verir.
    // Ayrı bir model olabilir: özet basit bir iş olduğu için küçük ve hızlı
    // bir model genelde yeter, ama önemli bilgileri atlamaması gerekir.
    model: fallbackModel,
    // Dizi = koşullardan biri sağlanınca özetle.
    // { tokens, messages } tek nesnede yazılsaydı ikisi birden gerekirdi.
    trigger: [{ messages: 6 }, { tokens: 1000 }],
    keep: { messages: 2 },
});

// Her model çağrısından önce fallbackModel soruya uygun en fazla 2 tool seçer.
// Seçim için ayrı bir model çağrısı yapılır: süre ve maliyet artar, bu yüzden
// yalnızca çok sayıda tool olduğunda kullanmaya değer.
const toolSelector = llmToolSelectorMiddleware({
    model: fallbackModel,
    maxTools: 2,
});

// Seçilen model hata verirse sırayla bu modeller denenir.
const fallback = modelFallbackMiddleware(fallbackModel);

const agent = createAgent({
    model: basicModel,
    tools: [getWeather, getTime, getExchangeRate, translate],
    systemPrompt: "Türkçe ve en fazla 2 cümleyle cevap ver.",
    checkpointer: new MemorySaver(),
    // Sıra önemli: listedeki ilk middleware en dışta çalışır.
    // 1) Gerekirse geçmiş özetlenir.
    // 2) Soruya uygun tool'lar seçilir.
    // 3) Kısalan geçmişe göre model seçilir.
    // 4) Fallback o modeli dener; hata olursa yedeğe geçer.
    // dynamicModelSelection fallback'ten sonra gelseydi yedek modeli tekrar ezerdi.
    middleware: [summarization, toolSelector, dynamicModelSelection, fallback],
});

async function ask(thread_id: string, question: string) {
    console.log(`\n[${thread_id}] Soru : ${question}`);
    const response = await agent.invoke(
        { messages: [{ role: "user", content: question }] },
        { configurable: { thread_id } },
    );
    const last = response.messages[response.messages.length - 1];
    const { model } = last.response_metadata as { model?: string };
    console.log(`  (cevaplayan: ${model})`);
    console.log(`[${thread_id}] Cevap: ${last.content}`);
    console.log(`  (hafızadaki mesaj sayısı: ${response.messages.length})`);

    // Özetlendiyse ilk mesaj özet olur.
    const first = response.messages[0];
    if (first.getType() === "human" && first.content !== question && String(first.content).includes("summary")) {
        console.log(`  (özet: ${String(first.content).slice(0, 300)}...)`);
    }
}

await ask("sohbet-1", "Merhaba, benim adım Ayşe ve kedimin adı Pamuk."); // küçük model çalışır
await ask("sohbet-1", "Kedimin adı ne?"); //                                küçük model çalışır
await ask("sohbet-1", "Peki benim adım ne?"); // büyük model hata verir -> yedek model cevaplar
await ask("sohbet-1", "Kedim kaç yaşında olabilir, tahmin et."); // 7 mesaj -> özetlenir
await ask("sohbet-1", "Benim ve kedimin adı neydi?"); // özetten hatırlamalı
await ask("sohbet-2", "Paris'te hava nasıl?"); // tool seçici yalnızca hava/saat tool'larını bırakmalı
