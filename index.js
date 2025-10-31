// Import required modules
const express = require("express");
const axios = require("axios");
const dotenv = require("dotenv");

// Load .env
dotenv.config();
const app = express();
app.use(express.json());

// ===== ENV VARIABLES =====
const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN;
const PAGE_ACCESS_TOKEN = process.env.PAGE_ACCESS_TOKEN; // Page Access Token (from Meta)
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const SERP_API_KEY = process.env.SERP_API_KEY;

// ===== LOGGING =====
let chatLogs = [];

function logInteraction(userMessage, botReply) {
  const timestamp = new Date().toISOString();
  chatLogs.push({ userMessage, botReply, timestamp });
  console.log(`💬 ${userMessage}`);
  console.log(`🤖 ${botReply}`);
}

// ===== WEBHOOK VERIFY =====
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode && token === VERIFY_TOKEN) {
    console.log("✅ Webhook verified");
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// ===== WEBHOOK MESSAGE HANDLER =====
app.post("/webhook", async (req, res) => {
  try {
    const body = req.body;

    if (body.object === "instagram") {
      for (const entry of body.entry) {
        const messaging = entry.messaging || [];

        for (const event of messaging) {
          if (event.message && event.message.text) {
            const senderId = event.sender.id;
            const userMessage = event.message.text;
            let prompt = userMessage;

            // SERP integration if "search:"
            if (userMessage.toLowerCase().startsWith("search:")) {
              const query = userMessage.slice(7).trim();
              try {
                const serpRes = await axios.get("https://serpapi.com/search.json", {
                  params: {
                    q: query,
                    api_key: SERP_API_KEY,
                    engine: "google"
                  }
                });
                const results = serpRes.data.organic_results
                  .slice(0, 3)
                  .map(r => `${r.title}: ${r.snippet}`)
                  .join("\n");
                prompt = `Search results for "${query}":\n${results}\n\nNow reply to the user.`;
              } catch (err) {
                prompt = `Couldn't fetch search results for "${query}".`;
              }
            }

            // Generate reply using Gemini
            let geminiReply = "Sorry, couldn't reply right now.";
            try {
              const gemRes = await axios.post(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key=${GEMINI_API_KEY}`,
                {
                  contents: [{ parts: [{ text: prompt }] }]
                },
                { headers: { "Content-Type": "application/json" } }
              );

              geminiReply = gemRes.data.candidates?.[0]?.content?.parts?.[0]?.text || geminiReply;
            } catch (err) {
              console.error("❌ Gemini error:", err.message);
            }

            // Send message back via Instagram Graph API
            await sendMessage(senderId, geminiReply);
            logInteraction(userMessage, geminiReply);
          }
        }
      }

      res.status(200).send("EVENT_RECEIVED");
    } else res.sendStatus(404);
  } catch (err) {
    console.error("❌ POST /webhook error:", err.message);
    res.sendStatus(500);
  }
});

// ===== SEND MESSAGE FUNCTION (correct endpoint) =====
async function sendMessage(recipientId, messageText) {
  try {
    await axios.post(
      `https://graph.facebook.com/v18.0/me/messages`,
      {
        recipient: { id: recipientId },
        message: { text: messageText }
      },
      {
        params: { access_token: PAGE_ACCESS_TOKEN },
        headers: { "Content-Type": "application/json" }
      }
    );
    console.log("✅ Message sent");
  } catch (err) {
    console.error("❌ sendMessage error:", err.message);
  }
}

// ===== CHAT LOGS =====
app.get("/logs", (req, res) => res.json(chatLogs));

// ===== START SERVER =====
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));

module.exports = app;
