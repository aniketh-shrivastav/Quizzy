// public/script.js
document.getElementById("generate").addEventListener("click", async () => {
  const videoUrl = document.getElementById("videoUrl").value.trim();
  const numQs = Number(document.getElementById("numQs").value || 5);
  const difficulty = document.getElementById("difficulty").value;
  const transcript = document.getElementById("transcript").value.trim();

  if (!videoUrl) {
    alert("Please provide a YouTube URL or ID");
    return;
  }

  const status = document.getElementById("status");
  status.textContent = "Generating quiz… (this may take a few seconds)";

  const resp = await fetch("/api/generate-quiz", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      videoUrl,
      numQuestions: numQs,
      difficulty,
      transcriptOverride: transcript,
    }),
  });

  const data = await resp.json();
  if (!data.ok) {
    status.textContent = "Error: " + (data.error || JSON.stringify(data));
    document.getElementById("quizOutput").innerHTML = "";
    return;
  }

  status.textContent = "Quiz generated!";
  const quiz = data.quiz;
  const out = document.getElementById("quizOutput");
  out.innerHTML = `<h2>Quiz for ${quiz.videoUrl || videoUrl}</h2>`;
  const list = document.createElement("div");
  quiz.questions.forEach((q, idx) => {
    const qdiv = document.createElement("div");
    qdiv.className = "question";
    qdiv.innerHTML = `
      <div class="qhead">Q${idx + 1} ${
      q.timestamp ? "(" + Math.floor(q.timestamp) + "s)" : ""
    }</div>
      <div class="qtext">${q.question}</div>
      <ol type="A">
        ${q.options
          .map(
            (o, i) =>
              `<li ${i === q.correctIndex ? 'class="correct"' : ""}>${o}</li>`
          )
          .join("")}
      </ol>
      ${
        q.explanation
          ? `<div class="explain">Explanation: ${q.explanation}</div>`
          : ""
      }
    `;
    list.appendChild(qdiv);
  });
  out.appendChild(list);

  // Show raw model output option
  const rawBtn = document.createElement("button");
  rawBtn.textContent = "Show raw model output";
  rawBtn.onclick = () => alert(data.rawModelOutput);
  out.appendChild(rawBtn);
});
