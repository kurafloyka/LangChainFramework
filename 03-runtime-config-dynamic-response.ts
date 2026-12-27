import "dotenv/config";
import { ChatOllama } from "@langchain/ollama";
import { createAgent, tool, type ToolRuntime } from "langchain";
import { z } from "zod";

// Aynı agent + aynı soru + farklı config = farklı cevap
//
// Video 12: Agent, runtime config'i invoke'un 2. parametresi olarak alır.
// Video 13: Tool, bu bilgiyi config.context'ten okur ve cevap kullanıcıya
//           göre değişir.
//
// Kullanım: npx tsx 03-runtime-config-dynamic-response.ts

// Agent'ın çalışırken alacağı config'in şekli.
const contextSchema = z.object({
    user_id: z.string(),
});

// Örnek veri: gerçek uygulamada veritabanından gelir.
const orders = new Map([
    ["1", "Kitap (kargoda), Kalem (teslim edildi)"],
    ["2", "Laptop (hazırlanıyor)"],
]);

// --- Video 13: tool bilgiyi config'ten alır ---
// 1. parametre (_input): modelden gelir, burada boş.
// 2. parametre (config): agent.invoke'a verilen context'i taşır.
const getUserOrders = tool(
    async (_input, config: ToolRuntime<unknown, typeof contextSchema>) => {
        const { user_id } = config.context;
        return orders.get(user_id) ?? "Sipariş bulunamadı";
    },
    {
        name: "get_user_orders",
        description: "Soruyu soran kullanıcının siparişlerini getirir",
        schema: z.object({}),
    },
);

const agent = createAgent({
    model: new ChatOllama({
        model: "qwen3:14b",
        baseUrl: "http://localhost:11434",
        temperature: 0.3,
    }),
    tools: [getUserOrders],
    contextSchema,
    systemPrompt: "Türkçe ve kısa cevap ver.",
});

// --- Video 12: agent config'i girdi olarak alır ---
// Agent bir kez oluşturuldu; her çağrıda yalnızca user_id değişiyor.
for (const user_id of ["1", "2", "3"]) {
    const response = await agent.invoke(
        { messages: [{ role: "user", content: "Siparişlerim neler?" }] }, // 1: soru
        { context: { user_id } }, // 2: runtime config
    );

    console.log(`\n[user_id: ${user_id}]`);
    console.log(response.messages[response.messages.length - 1].content);
}
