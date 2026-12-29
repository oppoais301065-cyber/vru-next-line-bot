
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_MODEL = "gemini-3.5-flash-lite";
// จดจำขั้นตอนการแจ้งปัญหาของนักเรียน
const schoolReportSessions = new Map();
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

วิเคราะห์เจตนาของข้อความ และตอบเป็น JSON เท่านั้น

รูปแบบ JSON:

{
  "intent": "task",
  "title": "",
  "subject": "",
  "detail": "",
  "dueDate": "",
  "itemName": "",
  "location": "",
  "eventDate": "",
   "query": "",
  "category": "",
  "urgency": "",
  "replyText": ""
}

intent เลือกได้เพียง 5 แบบ:
1. task = แจ้งการบ้านหรืองาน
2. lost = แจ้งของหาย
3. found = แจ้งพบของ
4. search_lost = ผู้ใช้ทำของหายและต้องการค้นหาของที่มีคนพบ
5. search_found = ผู้ใช้ต้องการค้นหาประกาศของหาย
6. school_report = แจ้งปัญหาภายในโรงเรียน
7. chat = ข้อความทั่วไป
กติกา:
- ห้ามแต่งข้อมูลที่ไม่มีในข้อความ
- ถ้าแจ้งงาน ให้แยกชื่องาน วิชา รายละเอียด และวันกำหนดส่ง
- ถ้าแจ้งของหาย ให้ระบุชื่อสิ่งของ รายละเอียด สถานที่ และวันที่หาย
- ถ้าแจ้งพบของ ให้ระบุชื่อสิ่งของ รายละเอียด สถานที่ และวันที่พบ
- ถ้าค้นหาของ ให้ใส่คำค้นใน query
- คำว่า พรุ่งนี้ มะรืนนี้ หรือวันศุกร์ ให้คำนวณวันที่จากวันนี้
- วันที่ทั้งหมดใช้รูปแบบ YYYY-MM-DD
- ถ้าไม่ทราบวันที่ ให้ใส่ค่าว่าง
- ใช้ภาษาไทยในการตอบ
- ถ้าข้อมูลไม่ครบ ให้ถามข้อมูลเพิ่มเติม
- ถ้าเป็นข้อความทั่วไป ให้ตอบอย่างเป็นมิตร
- ถ้าข้อความมีเจตนาแจ้งปัญหา ร้องเรียน หรือรายงานความเสียหายในโรงเรียน ให้เลือก intent เป็น school_report
- คำสำคัญ เช่น ห้องน้ำสกปรก น้ำไม่ไหล ไฟเสีย พัดลมเสีย โต๊ะพัง เก้าอี้ชำรุด ขยะล้น ให้พิจารณาเป็น school_report
- ถ้าเป็น school_report ให้แยก category, detail, location และ urgency
- urgency เลือกเป็น ปกติ, เร่งด่วน หรือฉุกเฉิน ตามข้อความที่ผู้ใช้ระบุ
- ห้ามเปลี่ยนข้อความทั่วไปให้กลายเป็นการแจ้งงานหรือของหายโดยไม่มีหลักฐาน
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

// ส่งข้อมูลไป Google Sheets
async function sendToSheets(data) {
  const sheetUrl = process.env.GOOGLE_SHEETS_URL;
  const sheetSecret = process.env.GOOGLE_SHEETS_SECRET;

  if (!sheetUrl || !sheetSecret) {
    throw new Error("Google Sheets settings missing");
  }

  const response = await fetch(sheetUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      ...data,
      secret: sheetSecret
    })
  });

  const result = await response.json();

  if (!response.ok || result.success !== true) {
    console.log("Sheets error:", JSON.stringify(result));
    throw new Error("Google Sheets request failed");
  }

  return result;
}

// ตอบข้อความกลับ LINE
// ตรวจสอบโหมดแอดมิน
async function checkHumanMode(userId) {
  const result = await sendToSheets({
    action: "checkHumanMode",
    userId: userId
  });

  return result.humanMode === true;
}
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
    const userId = event.source?.userId || "";
    // ถ้านักเรียนอยู่ในโหมดแอดมิน ให้หยุดการตอบอัตโนมัติ
const isHumanMode = await checkHumanMode(userId);

if (isHumanMode) {
  console.log("Human mode active for:", userId);
  return;
}

 // ตรวจจับคำสั่งแจ้งปัญหาด้วยคีย์เวิร์ดก่อนเรียก AI


// ระบบแจ้งปัญหาโรงเรียนแบบไม่ใช้ AI
let schoolSession = schoolReportSessions.get(userId);

if (schoolSession) {

  if (schoolSession.step === "category") {
    schoolSession.category = message;
    schoolSession.step = "detail";
    schoolReportSessions.set(userId, schoolSession);

    await replyLine(
      token,
      event.replyToken,
      "📝 กรุณาอธิบายรายละเอียดของปัญหาที่พบค่ะ"
    );
    return;
  }

  if (schoolSession.step === "detail") {
    schoolSession.detail = message;
    schoolSession.step = "location";
    schoolReportSessions.set(userId, schoolSession);

    await replyLine(
      token,
      event.replyToken,
      "📍 พบปัญหาที่บริเวณไหน อาคารหรือห้องอะไรคะ?"
    );
    return;
  }

  if (schoolSession.step === "location") {
    schoolSession.location = message;
    schoolSession.step = "urgency";
    schoolReportSessions.set(userId, schoolSession);

    await replyLine(
      token,
      event.replyToken,
      "⏰ ปัญหานี้มีความเร่งด่วนระดับไหนคะ? พิมพ์ ปกติ, เร่งด่วน หรือฉุกเฉิน"
    );
    return;
  }

  if (schoolSession.step === "urgency") {
    schoolSession.urgency = message;

    const result = await sendToSheets({
      type: "school_report",
      id: "SR-" + Date.now(),
      category: schoolSession.category,
      detail: schoolSession.detail,
      location: schoolSession.location,
      urgency: message,
      userId
    });

    schoolReportSessions.delete(userId);

    await replyLine(
      token,
      event.replyToken,
      result.success
        ? "✅ รับแจ้งปัญหาเรียบร้อยแล้วค่ะ 💗\nขอบคุณที่ช่วยแจ้งให้โรงเรียนทราบนะคะ"
        : "ขออภัยค่ะ ไม่สามารถบันทึกข้อมูลได้ กรุณาลองใหม่อีกครั้งค่ะ"
    );
    return;
  }
}

// ตรวจจับคำสั่งเริ่มแจ้งปัญหา
const schoolKeywords = ["แจ้งปัญหา", "ร้องเรียน"];

const isSchoolReport = schoolKeywords.some(keyword =>
  message.includes(keyword)
);

if (isSchoolReport) {
  schoolReportSessions.set(userId, {
    step: "category"
  });

  await replyLine(
    token,
    event.replyToken,
    "📢 ระบบแจ้งปัญหาภายในโรงเรียนค่ะ 💗\n\nกรุณาระบุประเภทปัญหาที่พบ เช่น ห้องน้ำ น้ำประปา ไฟฟ้า หรืออุปกรณ์ชำรุด"
  );
  return;
}

const ai = await askGemini(message);

    // 1. แจ้งงาน
    if (ai.intent === "task") {
      await sendToSheets({
        type: "task",
        id: "TASK-" + Date.now(),
        title: ai.title || message,
        subject: ai.subject || "",
        detail: ai.detail || "",
        dueDate: ai.dueDate || "",
        userId
      });

      await replyLine(
        token,
        event.replyToken,
        ai.replyText ||
        `บันทึกงานเรียบร้อยค่ะ 💗
งาน: ${ai.title || "-"}
วิชา: ${ai.subject || "-"}
กำหนดส่ง: ${ai.dueDate || "ไม่ระบุ"}`
      );
      return;
    }

    // 2. แจ้งของหาย
    if (ai.intent === "lost" || ai.intent === "found") {
      if (!ai.itemName || !ai.location) {
        await replyLine(
          token,
          event.replyToken,
          "ขอรายละเอียดชื่อสิ่งของและสถานที่เพิ่มเติมหน่อยนะคะ 💗"
        );
        return;
      }

      await sendToSheets({
        type: ai.intent,
        id: "LF-" + Date.now(),
        itemName: ai.itemName,
        detail: ai.detail || "",
        location: ai.location,
        eventDate: ai.eventDate || "",
        userId
      });

      const label = ai.intent === "lost"
        ? "แจ้งของหาย"
        : "แจ้งพบของ";

      await replyLine(
        token,
        event.replyToken,
        ai.replyText ||
        `บันทึก${label}เรียบร้อยค่ะ 💗
สิ่งของ: ${ai.itemName}
สถานที่: ${ai.location}
วันที่: ${ai.eventDate || "ไม่ระบุ"}`
      );
      return;
    }

    // 3. ค้นหาของหายและของที่พบ
    if (
      ai.intent === "search_lost" ||
      ai.intent === "search_found"
    ) {
      if (!ai.query) {
        await replyLine(
          token,
          event.replyToken,
          "ช่วยบอกชื่อสิ่งของที่ต้องการค้นหาเพิ่มเติมหน่อยนะคะ 💗"
        );
        return;
      }

      const result = await sendToSheets({
        action: "searchLostFound",
        searchType: ai.intent === "search_lost"
          ? "lost"
          : "found",
        query: ai.query
      });

      const matches = result.matches || [];

      if (matches.length === 0) {
        await replyLine(
          token,
          event.replyToken,
          "ตอนนี้ยังไม่พบรายการที่ตรงกันค่ะ 💗\nลองค้นหาอีกครั้งภายหลังได้นะคะ"
        );
        return;
      }

      const list = matches.map((item, index) =>
        `${index + 1}. ${item.itemName}
รายละเอียด: ${item.detail || "-"}
สถานที่: ${item.location || "-"}
วันที่: ${item.date || "-"}
สถานะ: ${item.status || "-"}`
      ).join("\n\n");

      await replyLine(
        token,
        event.replyToken,
        `🔎 พบรายการที่อาจตรงกันค่ะ\n\n${list}\n\nหากเป็นของของคุณ กรุณาติดต่อผู้ดูแลโรงเรียนเพื่อตรวจสอบและรับคืนค่ะ`
      );
      return;
    }
    // 4. แจ้งปัญหาภายในโรงเรียน
    if (ai.intent === "school_report") {
      if (!ai.category || !ai.detail || !ai.location) {
        await replyLine(
          token,
          event.replyToken,
          "ขอรายละเอียดเพิ่มเติมหน่อยนะคะ 💗 กรุณาระบุประเภทปัญหา รายละเอียด และสถานที่ที่พบปัญหาค่ะ"
        );
        return;
      }

      const result = await sendToSheets({
        type: "school_report",
        category: ai.category,
        detail: ai.detail,
        location: ai.location,
        urgency: ai.urgency || "ปกติ",
        userId: event.source.userId || ""
      });

      await replyLine(
        token,
        event.replyToken,
        result.success
          ? "รับแจ้งปัญหาภายในโรงเรียนเรียบร้อยแล้วค่ะ 💗\nขอบคุณที่ช่วยแจ้งให้โรงเรียนทราบนะคะ"
          : "ขออภัยค่ะ ยังไม่สามารถบันทึกข้อมูลได้"
      );
      return;
    }
    // 4. ข้อความทั่วไป
    await replyLine(
      token,
      event.replyToken,
      ai.replyText ||
      "สวัสดีค่ะ 💗 VRU NEXT IN LINE พร้อมช่วยเหลือนะคะ"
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
