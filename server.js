
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_MODEL = "gemini-3.8-flash";

app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

app.get("/", (req, res) => {
  res.status(200).send("VRU NEXT IN LINE is running!");
});

// วันที่ประเทศไทย
function getThailandDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const values = {};
  for (const part of parts) {
    values[part.type] = part.value;
  }

  return `${values.year}-${values.month}-${values.day}`;
}

// เรียก Gemini AI
async function askGemini(message) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is missing");
  }

  const today = getThailandDate();

  const prompt = `
วันนี้คือวันที่ ${today} ตามเวลาไทย

อ่านข้อความจากนักเรียน:
${message}

จงวิเคราะห์ว่าเป็นการแจ้งงานหรือข้อความพูดคุยทั่วไป

ตอบเป็น JSON เท่านั้น ตามรูปแบบนี้:

{
  "isTask": true,
  "title": "ชื่องาน",
  "subject": "วิชา",
  "detail": "รายละเอียด",
  "dueDate": "YYYY-MM-DD",
  "replyText": "ข้อความตอบกลับ"
}

กติกา:
1. ถ้าเป็นการแจ้งงานหรือการบ้าน ให้ isTask เป็น true
2. ถ้าเป็นข้อความทั่วไป ให้ isTask เป็น false
3. ห้ามแต่งข้อมูลที่ไม่มีในข้อความ
4. ถ้าไม่ทราบวิชา ให้ใส่ค่าว่าง
5. ถ้าไม่มีกำหนดส่ง ให้ dueDate เป็นค่าว่าง
6. คำว่า พรุ่งนี้ มะรืนนี้ หรือวันศุกร์
   ให้คำนวณจากวันที่ปัจจุบันตามเวลาไทย
7. dueDate ต้องเป็น YYYY-MM-DD
8. ใช้ภาษาไทยในการตอบกลับ
9. ถ้าเป็นงาน ให้ replyText สรุปข้อมูลงาน
10. ถ้าข้อมูลไม่ชัดเจน ให้แจ้งผู้ใช้ถามเพิ่มเติม
`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [{
          parts: [{ text: prompt }]
        }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2
        }
      })
    }
  );

  const result = await response.json();

  if (!response.ok) {
    console.log("Gemini error:", JSON.stringify(result));
    throw new Error("Gemini API request failed");
  }

  const answer = result.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("");

  if (!answer) {
    throw new Error("Gemini returned no answer");
  }

  return JSON.parse(answer);
}

// ตอบข้อความกลับ LINE
async function replyLine(accessToken, replyToken, text) {
  const response = await fetch(
    "https://api.line.me/v2/bot/message/reply",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + accessToken
      },
      body: JSON.stringify({
        replyToken: replyToken,
        messages: [{
          type: "text",
          text: String(text).slice(0, 4900)
        }]
      })
    }
  );

  if (!response.ok) {
    console.log("LINE reply error:", await response.text());
    throw new Error("LINE reply failed");
  }
}

// ประมวลผลข้อความ
async function processMessage(event) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;

  try {
    const message = event.message.text;

    // ให้ AI วิเคราะห์ข้อความ
    const ai = await askGemini(message);

    // ถ้าไม่ใช่งาน ไม่ต้องบันทึกลงชีต
    if (!ai.isTask) {
      await replyLine(
        token,
        event.replyToken,
        ai.replyText || "สวัสดีค่ะ 💗 VRU NEXT IN LINE พร้อมช่วยนะคะ"
      );
      return;
    }

    // ตรวจสอบการเชื่อมต่อ Google Sheets
    const sheetUrl = process.env.GOOGLE_SHEETS_URL;
    const sheetSecret = process.env.GOOGLE_SHEETS_SECRET;

    if (!sheetUrl || !sheetSecret) {
      throw new Error("Google Sheets settings missing");
    }

    // บันทึกข้อมูลลง Google Sheets
    const sheetResponse = await fetch(sheetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        secret: sheetSecret,
        id: "TASK-" + Date.now(),
        title: ai.title || message,
        subject: ai.subject || "",
        detail: ai.detail || "",
        dueDate: ai.dueDate || "",
        status: "ยังไม่เสร็จ"
      })
    });

    if (!sheetResponse.ok) {
      throw new Error("Google Sheets request failed");
    }

    const sheetResult = await sheetResponse.json();

    if (sheetResult.success !== true) {
      throw new Error("Google Sheets did not save the task");
    }

    console.log("Task saved:", ai.title);

    // ตอบสรุปกลับ LINE
    await replyLine(
      token,
      event.replyToken,
      ai.replyText ||
      `บันทึกงานเรียบร้อยค่ะ 💗
ชื่องาน: ${ai.title || "-"}
วิชา: ${ai.subject || "-"}
รายละเอียด: ${ai.detail || "-"}
กำหนดส่ง: ${ai.dueDate || "ไม่ระบุ"}`
    );

  } catch (error) {
    console.log("Processing error:", error.message);

    try {
      await replyLine(
        token,
        event.replyToken,
        "ขออภัยค่ะ ระบบมีปัญหาในการประมวลผล ลองส่งข้อความอีกครั้งนะคะ 💗"
      );
    } catch (replyError) {
      console.log("Error reply failed:", replyError.message);
    }
  }
}

// LINE Webhook
app.post("/webhook", (req, res) => {
  const signature = req.headers["x-line-signature"];
  const secret = process.env.LINE_CHANNEL_SECRET;
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;

  if (!secret || !token || !signature || !req.rawBody) {
    return res.sendStatus(401);
  }

  const hash = crypto
    .createHmac("sha256", secret)
    .update(req.rawBody)
    .digest("base64");

  const expected = Buffer.from(hash);
  const received = Buffer.from(signature);

  if (
    expected.length !== received.length ||
    !crypto.timingSafeEqual(expected, received)
  ) {
    return res.sendStatus(401);
  }

  res.sendStatus(200);

  const events = req.body.events || [];

  for (const event of events) {
    if (
      event.type === "message" &&
      event.message?.type === "text" &&
      event.replyToken
    ) {
      processMessage(event);
    }
  }
});

app.listen(PORT, () => {
  console.log("Server is running on port " + PORT);
});
