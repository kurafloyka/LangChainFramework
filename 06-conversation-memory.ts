import "dotenv/config";
import { MemorySaver } from "@langchain/langgraph";
import { ChatOllama } from "@langchain/ollama";
import { createAgent } from "langchain";

// Memory: agent'ın önceki mesajları hatırlaması.
//
// Model kendi başına hiçbir şey hatırlamaz; her invoke sıfırdan başlar.
//   checkpointer: konuşmayı her adımda kaydeder.
//   thread_id   : hangi konuşmanın devam edeceğini belirtir.
//
// Aynı thread_id -> konuşma devam eder, farklı thread_id -> yeni konuşma.
//
// Kullanım: npx tsx 06-conversation-memory.ts

const agent = createAgent({
    model: new ChatOllama({
        model: "qwen3:14b",
        baseUrl: "http://localhost:11434",
        temperature: 0,
    }),
    tools: [],
    systemPrompt: "Türkçe ve en fazla 2 cümleyle cevap ver.",
    // MemorySaver RAM'de tutar: program kapanınca hafıza silinir.
    // Kalıcı hafıza için veritabanı kullanan bir checkpointer gerekir.
    checkpointer: new MemorySaver(),
});

async function ask(thread_id: string, question: string) {
    // Yalnızca yeni mesaj gönderilir; eskileri checkpointer ekler.
    const response = await agent.invoke(
        { messages: [{ role: "user", content: question }] },
        { configurable: { thread_id } },
    );

    console.log(`\n[${thread_id}] Soru : ${question}`);
    console.log(`[${thread_id}] Cevap: ${response.messages[response.messages.length - 1].content}`);
    console.log(`[${thread_id}] Hafızadaki mesaj sayısı: ${response.messages.length}`);
}

await ask("sohbet-1", "Merhaba, benim adım Ayşe ve kedimin adı Pamuk.");
await ask("sohbet-1", "Benim ve kedimin adı ne?"); // aynı thread: hatırlar
await ask("sohbet-2", "Benim ve kedimin adı ne?"); // farklı thread: bilmez
