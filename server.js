
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

app.get("/", (req, res) => {
  res.status(200).send("VRU NEXT IN LINE is running!");
});

app.post("/webhook", async (req, res) => {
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
      event.type !== "message" ||
      event.message.type !== "text"
    ) continue;

    try {
      const message = event.message.text;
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
          secret: sheetSecret,
          id: "TASK-" + Date.now(),
          title: message,
          subject: "",
          detail: "ข้อความจาก LINE",
          dueDate: "",
          status: "รอแยกข้อมูลงาน"
        })
      });

      console.log("Google Sheets status:", response.status);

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
            text: "ได้รับข้อความแล้ว 💗"
          }]
        })
      });

    } catch (error) {
      console.log("Processing error:", error.message);
    }
  }
});

app.listen(PORT, () => {
  console.log("Server is running on port " + PORT);
});
