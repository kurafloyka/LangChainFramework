import "dotenv/config";
import { MemorySaver } from "@langchain/langgraph";
import { ChatOllama } from "@langchain/ollama";
import { createAgent, createMiddleware } from "langchain";

// Middleware: agent'ın adımları arasına giren kod.
// wrapModelCall her model çağrısını sarar; çağrıyı değiştirip
// handler(...) ile devam ettirir.
//
// Dynamic model selection: hangi modelin kullanılacağına her çağrıda karar verme.
// Bu örnekte karar, 06'daki hafızanın büyüklüğüne göre veriliyor:
//   Konuşma kısa -> küçük model (gemma4:12b)
//   Konuşma uzun -> büyük model (qwen3:14b)
//
// Kullanım: npx tsx 07-middleware-dynamic-model.ts

const baseUrl = "http://localhost:11434";
const basicModel = new ChatOllama({ model: "gemma4:12b", baseUrl, temperature: 0 });
const advancedModel = new ChatOllama({ model: "qwen3:14b", baseUrl, temperature: 0 });

// Bu sayıdan fazla mesaj varsa büyük modele geçilir.
const MAX_MESSAGES_FOR_BASIC = 3;

const dynamicModelSelection = createMiddleware({
    name: "DynamicModelSelection",
    wrapModelCall: (request, handler) => {
        // request.messages: checkpointer'ın eklediği geçmiş + yeni soru
        const messageCount = request.messages.length;
        const model = messageCount > MAX_MESSAGES_FOR_BASIC ? advancedModel : basicModel;

        console.log(`  (middleware: ${messageCount} mesaj -> ${model.model})`);
        return handler({ ...request, model });
    },
});

const agent = createAgent({
    model: basicModel, // varsayılan; middleware her çağrıda değiştirebilir
    tools: [],
    systemPrompt: "Türkçe ve en fazla 2 cümleyle cevap ver.",
    checkpointer: new MemorySaver(),
    middleware: [dynamicModelSelection],
});

async function ask(thread_id: string, question: string) {
    console.log(`\n[${thread_id}] Soru : ${question}`);
    const response = await agent.invoke(
        { messages: [{ role: "user", content: question }] },
        { configurable: { thread_id } },
    );
    console.log(`[${thread_id}] Cevap: ${response.messages[response.messages.length - 1].content}`);
}

await ask("sohbet-1", "Merhaba, benim adım Ayşe ve kedimin adı Pamuk."); // 1 mesaj  -> küçük
await ask("sohbet-1", "Kedimin adı ne?"); //                                3 mesaj  -> küçük
await ask("sohbet-1", "Peki benim adım ne?"); //                            5 mesaj  -> büyük
await ask("sohbet-2", "Benim adım ne?"); //                     yeni sohbet, 1 mesaj -> küçük
