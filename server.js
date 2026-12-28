
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;



app.get("/", (req, res) => {
  res.status(200).send("VRU NEXT IN LINE is running!");
});
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.post("/webhook", (req, res) => {
  const signature = req.headers["x-line-signature"];
  const secret = process.env.LINE_CHANNEL_SECRET;

  if (!secret || !signature) {
    return res.sendStatus(401);
  }

  const hash = crypto
    .createHmac("sha256", secret)
    .update(req.rawBody)
    .digest("base64");

  const a = Buffer.from(hash);
  const b = Buffer.from(signature);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.sendStatus(401);
  }

  const events = req.body.events || [];

  res.sendStatus(200);

  events.forEach(async (event) => {
    if (event.type === "message" &&
        event.message.type === "text") {

      const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;

      if (!token) return;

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
  });
});

app.listen(PORT, () => {
  console.log("Server is running on port " + PORT);
});
