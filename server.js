// server.js
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fetch from "node-fetch"; // If Node <18, install node-fetch@2
import { PythonShell } from "python-shell";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const OPENAI_KEY = process.env.OPENAI_API_KEY;
const YT_API_KEY = process.env.YT_API_KEY;

if (!OPENAI_KEY) {
  console.warn("Warning: OPENAI_API_KEY not set in .env");
}
if (!YT_API_KEY) {
  console.warn("Warning: YT_API_KEY not set in .env");
}

// --- helper: extract YouTube video ID ---
function parseYouTubeId(urlOrId) {
  try {
    const reg = /(?:v=|\/videos\/|embed\/|youtu\.be\/|v=)([A-Za-z0-9_-]{11})/;
    const m = urlOrId.match(reg);
    if (m) return m[1];
    if (urlOrId.trim().length === 11) return urlOrId.trim();
    return null;
  } catch {
    return null;
  }
}

// --- check captions using YouTube API ---
async function hasCaptions(videoId) {
  const url = `https://www.googleapis.com/youtube/v3/captions?part=snippet&videoId=${videoId}&key=${YT_API_KEY}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    console.error("YouTube API error", await resp.text());
    return false;
  }
  const data = await resp.json();
  return data.items && data.items.length > 0;
}

// --- fetch transcript with Python ---
async function fetchTranscriptWithPython(videoId) {
  return new Promise((resolve, reject) => {
    PythonShell.run(
      "fetch_transcript.py",
      { args: [videoId] },
      (err, result) => {
        if (err) return reject(err);
        try {
          const parsed = JSON.parse(result.join("") || "{}");
          if (parsed.error) return reject(new Error(parsed.error));
          resolve(parsed.transcript);
        } catch (e) {
          reject(e);
        }
      }
    );
  });
}

// --- build GPT prompt ---
function buildPrompt({
  transcriptText,
  videoUrl,
  n = 5,
  difficulty = "medium",
}) {
  return `You are a helpful assistant that generates concise multiple-choice quizzes from a YouTube video transcript.
Rules:
- Output must be valid JSON ONLY (no extra commentary).
- JSON schema:
  {
    "videoUrl": "<the provided url>",
    "questions": [
      {
        "id": 1,
        "timestamp": 12,
        "question": "text",
        "options": ["optA","optB","optC","optD"],
        "correctIndex": 1,
        "explanation": "short explanation (optional)"
      }
    ]
  }
Instruction:
- Create ${n} ${difficulty} multiple-choice questions.
- Use transcript to find short snippets and assign timestamps where appropriate.
- Each question should have 3–5 options. Pick one correctIndex.
- Keep questions clear and independent. Use the transcript text when available.
Begin. Transcript follows:

TRANSCRIPT:
\`\`\`
${transcriptText}
\`\`\`
VIDEO_URL: ${videoUrl}`;
}

// --- main endpoint ---
app.post("/api/generate-quiz", async (req, res) => {
  try {
    const {
      videoUrl,
      numQuestions = 5,
      difficulty = "medium",
      transcriptOverride,
    } = req.body;

    if (!videoUrl) return res.status(400).json({ error: "videoUrl required" });

    const videoId = parseYouTubeId(videoUrl);
    let transcriptText = transcriptOverride || "";

    if (!transcriptText && videoId) {
      // Check captions exist
      const captionsAvailable = await hasCaptions(videoId);
      if (!captionsAvailable) {
        return res.status(400).json({
          error:
            "No captions available for this video. Please provide transcript manually.",
        });
      }

      // Try fetching transcript with Python
      try {
        transcriptText = await fetchTranscriptWithPython(videoId);
      } catch (err) {
        console.warn("Transcript fetch failed:", err?.message || err);
        return res.status(400).json({
          error:
            "Transcript could not be retrieved automatically. Please paste one manually.",
        });
      }
    }

    if (!transcriptText) {
      return res.status(400).json({
        error: "Transcript not available. Please paste one manually.",
      });
    }

    // Build GPT prompt
    const prompt = buildPrompt({
      transcriptText,
      videoUrl,
      n: Number(numQuestions),
      difficulty,
    });

    // Call OpenAI
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_KEY}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.7,
        max_tokens: 1200,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("OpenAI error:", errText);
      return res.status(502).json({ error: "GPT API error", details: errText });
    }

    const data = await response.json();
    const content =
      data.choices?.[0]?.message?.content || data.choices?.[0]?.text;

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      const firstBrace = content.indexOf("{");
      const lastBrace = content.lastIndexOf("}");
      if (firstBrace !== -1 && lastBrace !== -1) {
        try {
          parsed = JSON.parse(content.slice(firstBrace, lastBrace + 1));
        } catch {
          return res.status(500).json({
            error: "Failed to parse GPT response as JSON",
            raw: content,
          });
        }
      } else {
        return res
          .status(500)
          .json({ error: "GPT response not JSON", raw: content });
      }
    }

    return res.json({ ok: true, quiz: parsed, rawModelOutput: content });
  } catch (err) {
    console.error(err);
    return res
      .status(500)
      .json({ error: "server error", details: err.message });
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
