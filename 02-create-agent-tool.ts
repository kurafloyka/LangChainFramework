import "dotenv/config";
import { ChatOllama } from "@langchain/ollama";
import { createAgent, tool } from "langchain";
import { z } from "zod";

// 01-llm-invoke.ts (llm.invoke) ile 02-create-agent-tool.ts (createAgent) arasındaki fark:
//
// llm.invoke([...])
//   - Girdi: doğrudan mesaj dizisi -> [{ role, content }]
//   - Çıktı: tek bir mesaj         -> response.content
//   - Model tool çağırmak isterse, tool'u senin çalıştırman gerekir.
//
// agent.invoke({ messages: [...] })
//   - Girdi: messages alanı olan bir nesne -> { messages: [{ role, content }] }
//   - Çıktı: tüm konuşma -> response.messages (cevap son mesajdadır)
//   - Agent, tool'ları kendisi çalıştırır, sonucu modele geri verir ve
//     model son cevabı üretene kadar bu döngüyü sürdürür.

const llm = new ChatOllama({
    model: "qwen3:14b",
    baseUrl: "http://localhost:11434",
    temperature: 0.3,
});

// Örnek tool: sabit metin döndürür, gerçek hava durumu verisi değildir.
const getWeather = tool(
    async ({ city }) => `${city} için hava güneşli, 22°C`,
    {
        name: "get_weather",
        description: "Verilen şehrin hava durumunu getirir",
        schema: z.object({ city: z.string() }),
    },
);

const getTime = tool(
    async ({ city }) => `${city} için saat 14:30`,
    {
        name: "get_time",
        description: "Verilen şehrin saatini getirir",
        schema: z.object({ city: z.string() }),
    },
);

const agent = createAgent({
    model: llm,
    tools: [getWeather,getTime],
});

const response = await agent.invoke({
    //messages: [{ role: "user", content: "Paris'te hava nasıl?" }],
    //messages: [{ role: "user", content: "Paris'te saat kaç?" }],
    messages: [{ role: "user", content: "Paris'te hava nasıl ve saat kaç?" }],
});

// Son mesaj, modelin nihai cevabıdır.
console.log(response.messages[response.messages.length - 1].content);
//console.log(response);