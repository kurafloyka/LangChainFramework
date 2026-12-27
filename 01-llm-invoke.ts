import "dotenv/config";
import { ChatOllama } from "@langchain/ollama";

// 01-llm-invoke.ts: modeli doğrudan çağırma (llm.invoke)
// createAgent kullanan hali için 02-create-agent-tool.ts dosyasına bak.
//
// llm.invoke([...])
//   - Girdi: doğrudan mesaj dizisi -> [{ role, content }]
//     { messages: [...] } yazılırsa TypeScript hata verir (ts 2353),
//     çünkü bu format agent.invoke içindir.
//   - Çıktı: tek bir mesaj -> response.content
//   - Tool döngüsü yoktur: model tool çağırmak isterse, tool'u senin
//     çalıştırıp sonucu modele geri vermen gerekir.
//
// Ne zaman kullanılır?
//   - Tool gerektirmeyen soru-cevap, özetleme, çeviri gibi işlerde.

const llm = new ChatOllama({
    model: "qwen3:14b",
    baseUrl: "http://localhost:11434",
    temperature: 0.3,
});

const response = await llm.invoke([
    { role: "user", content: "What is the capital of France?" },
]);

// Çıktı tek mesaj olduğu için cevap doğrudan content alanındadır.
console.log(response.content);
