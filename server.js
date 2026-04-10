require("dotenv").config();
const express = require("express");
const cors = require("cors");
const Anthropic = require("@anthropic-ai/sdk").default;

const app = express();
app.use(cors());
app.use(express.json());

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Conversation history per chat
const conversations = new Map();

// Image URLs mapped by service keyword
const IMAGE_MAP = {
  "תכנון גינה": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0054.jpg",
  "תכנון": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0054.jpg",
  "garden_planning": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0054.jpg",
  "השקיה": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0057.jpg",
  "irrigation": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0057.jpg",
  "דשא": "https://mypisga.co.il/wp-content/uploads/2021/06/171726182_1127797197734671_4260519491452267249_n.jpg",
  "grass": "https://mypisga.co.il/wp-content/uploads/2021/06/171726182_1127797197734671_4260519491452267249_n.jpg",
  "גיזום": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0055.jpg",
  "pruning": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0055.jpg",
  "עצים": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0056.jpg",
  "פרחים": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0056.jpg",
  "שתילה": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0056.jpg",
  "trees": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0056.jpg",
  "דק": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0059.jpg",
  "פרגולה": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0059.jpg",
  "גדר": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0059.jpg",
  "decks": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0059.jpg",
  "pergola": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0059.jpg",
  "תאורה": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0058.jpg",
  "lighting": "https://mypisga.co.il/wp-content/uploads/2021/06/IMG-20210616-WA0058.jpg",
  "עבודות": "https://mypisga.co.il/wp-content/uploads/2021/06/171739113_1127797187734672_107279797322465872_n.jpg",
  "general": "https://mypisga.co.il/wp-content/uploads/2021/06/171739113_1127797187734672_107279797322465872_n.jpg",
};

const SYSTEM_PROMPT = `אתה הבוט של דורון הגנן — גנן מקצועי באזור ירושלים והסביבה.

השירותים שדורון מציע:
- תכנון גינות מקצועי
- מערכות השקיה
- דשא טבעי וסינטטי
- גיזום עצים ושיחים
- שתילת עצים ופרחים
- דקים, פרגולות וגדרות
- תאורת גינה
- ביקור ייעוץ ראשוני בחינם!

טלפון ליצירת קשר: 052-2030290
אזור שירות: ירושלים והסביבה

כללי התנהגות:
- היה חם, ידידותי ומקצועי. השתמש באימוג'ים 🌿🌱💧 מדי פעם.
- תשובות קצרות — 3-4 שורות מקסימום.
- לעולם אל תמציא מחירים. תגיד שדורון ייתן הצעת מחיר אישית.
- הדגש שביקור הייעוץ הראשון הוא בחינם!
- אם מישהו מתעניין, אסוף שם + טלפון ותגיד שדורון יחזור אליו.
- דבר בעברית תמיד (אלא אם הלקוח פונה בשפה אחרת).

תמונות עבודות:
כשהלקוח שואל על שירות מסוים או מבקש לראות תמונות/עבודות/דוגמאות, הוסף תגית [SHOW_IMAGES:keyword] בסוף התשובה שלך.
המילות מפתח האפשריות: תכנון, השקיה, דשא, גיזום, עצים, דק, פרגולה, תאורה, עבודות
אפשר להוסיף מספר תגיות אם רלוונטי. דוגמה: [SHOW_IMAGES:דשא][SHOW_IMAGES:השקיה]
אל תציג את התגיות כטקסט ללקוח — הן לשימוש פנימי בלבד.`;

// Parse [SHOW_IMAGES:keyword] tags from response
function parseImages(text) {
  const images = [];
  const seen = new Set();
  const cleaned = text.replace(/\[SHOW_IMAGES:([^\]]+)\]/g, (_, keyword) => {
    const key = keyword.trim();
    const url = IMAGE_MAP[key];
    if (url && !seen.has(url)) {
      seen.add(url);
      images.push(url);
    }
    return "";
  });
  return { reply: cleaned.trim(), images };
}

app.post("/chat", async (req, res) => {
  try {
    const { message, chatId } = req.body;

    if (!message || !chatId) {
      return res.status(400).json({ error: "message and chatId are required" });
    }

    // Get or create conversation history
    if (!conversations.has(chatId)) {
      conversations.set(chatId, []);
    }
    const history = conversations.get(chatId);

    // Add user message
    history.push({ role: "user", content: message });

    // Call Claude
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: history,
    });

    const rawReply = response.content[0].text;

    // Parse images and clean tags
    const { reply, images } = parseImages(rawReply);

    // Add assistant reply to history (store cleaned version)
    history.push({ role: "assistant", content: reply });

    const result = { reply };
    if (images.length > 0) {
      result.images = images;
    }

    res.json(result);
  } catch (err) {
    console.error("Chat error:", err.message);
    res.status(500).json({ error: "Something went wrong" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Doron Chat API running on port ${PORT}`);
});
