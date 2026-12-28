
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

// เก็บข้อมูลดิบไว้ตรวจสอบลายเซ็นจาก LINE
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

// ตรวจสอบว่าเซิร์ฟเวอร์ออนไลน์
app.get("/", (req, res) => {
  res.status(200).send("VRU NEXT IN LINE is running!");
});

// รับ Webhook จาก LINE
app.post("/webhook", (req, res) => {
  const signature = req.headers["x-line-signature"];
  const secret = process.env.LINE_CHANNEL_SECRET;
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;

  // ตรวจสอบสถานะ โดยไม่แสดงค่า Secret หรือ Token
  console.log("Webhook check:", {
    hasSignature: !!signature,
    hasSecret: !!secret,
    hasToken: !!token,
    rawBodyLength: req.rawBody?.length
  });

  if (!secret) {
    console.log("ERROR: LINE_CHANNEL_SECRET is missing");
    return res.sendStatus(500);
  }

  if (!signature || !req.rawBody) {
    console.log("ERROR: Missing signature or raw body");
    return res.sendStatus(401);
  }

  // ตรวจสอบ Signature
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
    console.log("ERROR: Signature does not match");
    return res.sendStatus(401);
  }

  // ตอบ LINE ว่ารับข้อมูลแล้ว
  res.sendStatus(200);

  // ประมวลผลข้อความ
  const events = req.body.events || [];

  events.forEach(async (event) => {
    try {
      if (
        event.type === "message" &&
        event.message.type === "text"
      ) {
        if (!token) {
          console.log("ERROR: Access token is missing");
          return;
        }

        await fetch("https://api.line.me/v2/bot/message/reply", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token
          },
          body: JSON.stringify({
            replyToken: event.replyToken,
            messages: [{
              type: "text",
              text: "ได้รับข้อความแล้ว 💗\nVRU NEXT IN LINE พร้อมช่วยเธอแล้ว!"
            }]
          })
        });
      }
    } catch (error) {
      console.log("Reply error:", error.message);
    }
  });
});

app.listen(PORT, () => {
  console.log("ENV CHECK:", {
    test: !!process.env.TEST_VARIABLE,
    secret: !!process.env.LINE_CHANNEL_SECRET,
    token: !!process.env.LINE_CHANNEL_ACCESS_TOKEN
  });

  console.log("Server is running on port " + PORT);
});
