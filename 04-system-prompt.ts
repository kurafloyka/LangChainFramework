import "dotenv/config";
import { ChatOllama } from "@langchain/ollama";
import { createAgent, dynamicSystemPromptMiddleware } from "langchain";
import { z } from "zod";

// System prompt: modele rolünü, tarzını ve kurallarını söyleyen talimat.
// Kullanıcının sorusundan ayrıdır ve her model çağrısında gönderilir.
//
// 1) Sabit: systemPrompt -> agent oluşturulurken yazılır, hep aynıdır.
// 2) Dinamik: dynamicSystemPromptMiddleware -> her çağrıda config'e göre oluşur.
//
// Kullanım: npx tsx 04-system-prompt.ts

const llm = new ChatOllama({
    model: "qwen3:14b",
    baseUrl: "http://localhost:11434",
    temperature: 0.3,
});

// Tüm çağrılarda aynı soru sorulur; farkı system prompt yaratır.
const messages = [{ role: "user", content: "API nedir?" }];

// --- 1) Sabit system prompt ---
const pirateAgent = createAgent({
    model: llm,
    tools: [],
    systemPrompt: "Sen bir korsansın. Türkçe, korsan ağzıyla ve en fazla 2 cümleyle cevap ver.",
});

const pirateResponse = await pirateAgent.invoke({ messages });
console.log("\n[sabit: korsan]");
console.log(pirateResponse.messages[pirateResponse.messages.length - 1].content);

// --- 2) Dinamik system prompt ---
const contextSchema = z.object({
    level: z.enum(["çocuk", "yazılımcı"]),
});

const prompts = {
    çocuk: "Türkçe cevap ver. 7 yaşındaki bir çocuğa anlatır gibi, teknik terim kullanmadan en fazla 2 cümle yaz.",
    yazılımcı: "Türkçe cevap ver. Deneyimli bir yazılımcıya anlatır gibi, teknik terimlerle en fazla 2 cümle yaz.",
};

const teacherAgent = createAgent({
    model: llm,
    tools: [],
    contextSchema,
    middleware: [
        dynamicSystemPromptMiddleware<z.infer<typeof contextSchema>>(
            (_state, runtime) => prompts[runtime.context.level],
        ),
    ],
});

for (const level of ["çocuk", "yazılımcı"] as const) {
    const response = await teacherAgent.invoke({ messages }, { context: { level } });
    console.log(`\n[dinamik: ${level}]`);
    console.log(response.messages[response.messages.length - 1].content);
}
