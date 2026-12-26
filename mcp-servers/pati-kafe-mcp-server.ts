import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// Pati Kafe MCP Server
//
// MCP (Model Context Protocol): tool'ları bir uygulamaya gömmek yerine ayrı bir
// "server" olarak sunmanın standart yolu. Server tool'larını tanımlar; herhangi bir
// MCP client'ı (LangChain agent'ı, Claude Desktop, Claude Code, IDE'ler...) bağlanıp
// bu tool'ları listeleyebilir ve çağırabilir. Tool'u bir kez yazarsın, her yerde kullanırsın.
//
// Bu server stdio üzerinden çalışır: client bu dosyayı alt süreç (child process)
// olarak başlatır ve stdin/stdout üzerinden JSON-RPC mesajlarıyla konuşur.
// Bu yüzden burada console.log KULLANILMAZ (stdout'u bozar); log için console.error.
//
// Tool'lar:
//   get_today          -> bugünün tarihi ve günü
//   next_weekday       -> verilen günün bir sonraki tarihi ("cumartesi" -> 2027-01-02)
//   check_availability -> bir gün için kalan kapasite
//   create_reservation -> rezervasyon oluşturur, rezervasyon kodu döndürür
//   list_reservations  -> bir günün rezervasyonları
//
// Rezervasyonlar bellekte tutulur (server kapanınca silinir); gerçek bir uygulamada
// burası bir veritabanı veya rezervasyon API'si olurdu.
//
// Tek başına test etmek için (tarayıcıda tool'ları dener):
//   npx @modelcontextprotocol/inspector npx tsx mcp-servers/pati-kafe-mcp-server.ts

const WEEKDAYS = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"] as const;
const DAILY_CAPACITY = 30; // kafeye bir günde alınabilecek en fazla kişi
const CLOSED_DAY = 1; // Pazartesi (el kitabına göre temizlik ve veteriner kontrolü)

type Reservation = { code: string; name: string; date: string; time: string; people: number; note?: string };

const formatDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDate = (s: string) => new Date(`${s}T12:00:00`);
const weekdayOf = (s: string) => WEEKDAYS[parseDate(s).getDay()];

// Örnek olsun diye birkaç dolu rezervasyon: önümüzdeki cumartesi neredeyse dolu.
const reservations: Reservation[] = [];
{
    const saturday = new Date();
    saturday.setDate(saturday.getDate() + ((6 - saturday.getDay() + 7) % 7 || 7));
    const s = formatDate(saturday);
    reservations.push(
        { code: "PK-1001", name: "Grup: Doğum günü", date: s, time: "13:00", people: 10 },
        { code: "PK-1002", name: "Kedi Yogası grubu", date: s, time: "10:30", people: 12 },
    );
}
let nextCode = 1003;

// Model bazen tarihi tahmin eder (örn. next_weekday'in sonucunu beklemeden 2023-10-14 yazar).
// Server girdiyi doğrular ve açıklayıcı bir hata döndürür; model hatayı görüp düzeltebilir.
// Tool'ları model çağırdığı için girdi doğrulaması her zaman server tarafında yapılmalı.
function validateDate(date: string): string | undefined {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parseDate(date).getTime())) {
        return `HATA: "${date}" geçerli bir tarih değil, YYYY-AA-GG kullan.`;
    }
    if (date < formatDate(new Date())) {
        return `HATA: ${date} geçmiş bir tarih. Bugün ${formatDate(new Date())}; doğru tarihi next_weekday veya get_today ile bul.`;
    }
}

const bookedOn = (date: string) => reservations.filter((r) => r.date === date).reduce((sum, r) => sum + r.people, 0);

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

const server = new McpServer({ name: "pati-kafe", version: "1.0.0" });

server.registerTool(
    "get_today",
    { description: "Bugünün tarihini (YYYY-AA-GG) ve haftanın gününü döndürür." },
    async () => {
        const today = formatDate(new Date());
        return text(`Bugün ${today}, ${weekdayOf(today)}.`);
    },
);

server.registerTool(
    "next_weekday",
    {
        description:
            "Verilen haftanın gününün bugünden sonraki ilk tarihini döndürür. " +
            "'Önümüzdeki cumartesi', 'gelecek pazar' gibi ifadeleri tarihe çevirmek için kullan.",
        inputSchema: { weekday: z.enum(WEEKDAYS).describe("Haftanın günü, küçük harfle, örn. cumartesi") },
    },
    async ({ weekday }) => {
        const d = new Date();
        const target = WEEKDAYS.indexOf(weekday);
        d.setDate(d.getDate() + ((target - d.getDay() + 7) % 7 || 7));
        return text(`Önümüzdeki ${weekday}: ${formatDate(d)}`);
    },
);

server.registerTool(
    "check_availability",
    {
        description: "Verilen tarihte kafede kaç kişilik yer kaldığını kontrol eder.",
        inputSchema: {
            date: z.string().describe("Tarih, YYYY-AA-GG biçiminde"),
            people: z.number().int().positive().describe("Kişi sayısı"),
        },
    },
    async ({ date, people }) => {
        const error = validateDate(date);
        if (error) return text(error);
        if (parseDate(date).getDay() === CLOSED_DAY) return text(`${date} (${weekdayOf(date)}): kafe kapalı.`);
        const left = DAILY_CAPACITY - bookedOn(date);
        return text(
            `${date} (${weekdayOf(date)}): ${left} kişilik yer kaldı. ` +
                (left >= people ? `${people} kişi için UYGUN.` : `${people} kişi için yer YOK.`),
        );
    },
);

server.registerTool(
    "create_reservation",
    {
        description: "Rezervasyon oluşturur. Önce check_availability ile yer olduğundan emin ol.",
        inputSchema: {
            name: z.string().describe("Rezervasyon sahibinin adı"),
            date: z.string().describe("Tarih, YYYY-AA-GG biçiminde"),
            time: z.string().describe("Saat, SS:DD biçiminde, örn. 14:00"),
            people: z.number().int().positive().describe("Kişi sayısı"),
            note: z.string().optional().describe("İsteğe bağlı not, örn. etkinlik adı"),
        },
    },
    async ({ name, date, time, people, note }) => {
        const error = validateDate(date);
        if (error) return text(error);
        if (parseDate(date).getDay() === CLOSED_DAY) return text(`HATA: ${date} pazartesi, kafe kapalı.`);
        if (DAILY_CAPACITY - bookedOn(date) < people) return text(`HATA: ${date} için ${people} kişilik yer yok.`);

        const reservation = { code: `PK-${nextCode++}`, name, date, time, people, note };
        reservations.push(reservation);
        console.error(`[pati-kafe-mcp] yeni rezervasyon: ${JSON.stringify(reservation)}`);
        return text(
            `Rezervasyon oluşturuldu. Kod: ${reservation.code}, ${name}, ${date} (${weekdayOf(date)}) ${time}, ${people} kişi` +
                (note ? `, not: ${note}` : ""),
        );
    },
);

server.registerTool(
    "list_reservations",
    {
        description: "Verilen tarihteki rezervasyonları listeler.",
        inputSchema: { date: z.string().describe("Tarih, YYYY-AA-GG biçiminde") },
    },
    async ({ date }) => {
        const list = reservations.filter((r) => r.date === date);
        if (list.length === 0) return text(`${date} için rezervasyon yok.`);
        return text(list.map((r) => `${r.code}: ${r.name}, ${r.time}, ${r.people} kişi${r.note ? `, ${r.note}` : ""}`).join("\n"));
    },
);

await server.connect(new StdioServerTransport());
console.error("[pati-kafe-mcp] server stdio üzerinde çalışıyor");
