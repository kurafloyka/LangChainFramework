import "dotenv/config";
import { ChatOllama } from "@langchain/ollama";
import { createAgent, tool } from "langchain";
import { z } from "zod";

// Response schema: agent'ın son cevabının yapısını tanımlar.
//
//   Şemasız: response.messages içindeki son mesaj -> serbest metin
//   Şemalı : response.structuredResponse          -> alanları belli bir nesne
//
// Şema yapıyı denetler, bilginin doğruluğunu garanti etmez.
//
// Kullanım: npx tsx 05-response-schema.ts

// describe() açıklamaları modele de gider, alanları doğru doldurmasına yardım eder.
const weatherSchema = z.object({
    city: z.string().describe("Şehir adı"),
    temperature: z.number().describe("Celsius cinsinden sıcaklık"),
    condition: z.enum(["güneşli", "bulutlu", "yağmurlu"]).describe("Hava durumu"),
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

const agent = createAgent({
    model: new ChatOllama({
        model: "qwen3:14b",
        baseUrl: "http://localhost:11434",
        temperature: 0,
        numPredict: 1000, // max token: her model cevabı için üst sınır
    }),
    tools: [getWeather],
    responseFormat: weatherSchema,
    // LangChain şemayı bu modele "extract-..." adlı bir tool olarak sunar.
    // qwen3 yönlendirilmezse onu çağırmayıp düz metin yazar ve
    // structuredResponse undefined kalır.
    systemPrompt:
        "Önce get_weather ile hava durumunu öğren. Sonra cevabı düz metin olarak yazma; son cevabı mutlaka adı extract ile başlayan tool'u çağırarak ver.",
});

const response = await agent.invoke(
    { messages: [{ role: "user", content: "Paris'te hava nasıl?" }] },
    { timeout: 30_000 }, // milisaniye: tüm agent çalışması en fazla 30 saniye
);

const weather = response.structuredResponse;
if (!weather) {
    throw new Error("Model cevabı şemaya uygun vermedi, tekrar dene.");
}
console.log(weather);

// Alanların tipi belli olduğu için kodda doğrudan kullanılabilir.
if (weather.temperature > 20 && weather.condition === "güneşli") {
    console.log(`${weather.city}: Güneş gözlüğünü unutma!`);
}
