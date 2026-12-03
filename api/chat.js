const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_CHARS = 11_000_000;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "ИИ пока не настроен: добавьте OPENAI_API_KEY в переменные окружения сервера." });

  try {
    const { message, subject = "Не выбран", grade = "9 класс", image } = req.body || {};
    const prompt = typeof message === "string" ? message.trim() : "";
    if (!prompt && !image) return res.status(400).json({ error: "Напиши вопрос или прикрепи фото." });
    if (prompt.length > 12000) return res.status(400).json({ error: "Сообщение слишком длинное." });

    const content = [{ type: "input_text", text: [
      "Предмет: " + String(subject).slice(0, 60),
      "Уровень: " + String(grade).slice(0, 30),
      "Запрос ученика: " + (prompt || "Разбери задание на фотографии.")
    ].join("\n") }];

    if (image) {
      if (typeof image !== "string" || image.length > MAX_IMAGE_CHARS) return res.status(400).json({ error: "Изображение слишком большое. Максимальный размер файла — 8 МБ." });
      const match = image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match || !ALLOWED_IMAGE_TYPES.has(match[1])) return res.status(400).json({ error: "Поддерживаются только изображения JPG, PNG и WebP." });
      content.push({ type: "input_image", image_url: image, detail: "high" });
    }

    const instructions = [
      "Ты — UCHI AI, доброжелательный школьный репетитор.",
      "Отвечай на русском языке, если ученик не попросил другой язык.",
      "Объясняй доступно для указанного класса, без лишней сложности.",
      "Для задач сначала кратко запиши, что дано и что нужно найти, затем покажи формулу или правило, решение по шагам и итоговый ответ.",
      "Проверяй вычисления и единицы измерения. Если данных не хватает или фото нечёткое, уточни это, не выдумывай условие.",
      "Для языковых заданий объясняй грамматику; для теории давай короткие структурированные объяснения и примеры.",
      "Не выдавай предположения за факты."
    ].join(" ");

    const upstream = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        instructions,
        input: [{ role: "user", content }],
        max_output_tokens: 1800
      })
    });
    const result = await upstream.json();
    if (!upstream.ok) {
      console.error("OpenAI API error:", result?.error?.message || upstream.status);
      return res.status(502).json({ error: "Не удалось получить ответ от ИИ. Попробуй ещё раз позже." });
    }
    const answer = (result.output || []).flatMap(item => item.content || [])
      .filter(item => item.type === "output_text").map(item => item.text).join("\n").trim();
    if (!answer) return res.status(502).json({ error: "ИИ вернул пустой ответ. Попробуй переформулировать задачу." });
    return res.status(200).json({ answer });
  } catch (error) {
    console.error("UCHI AI handler error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера." });
  }
}