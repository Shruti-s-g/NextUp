import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Route for analysis
  app.post("/api/analyze", async (req, res) => {
    try {
      const { tasks, currentTime } = req.body;
      if (!tasks || !Array.isArray(tasks)) {
        return res.status(400).json({ error: "Tasks must be provided as an array." });
      }

      const key = process.env.GEMINI_API_KEY;
      if (!key) {
        return res.status(400).json({ 
          error: "Gemini API Key is missing. Please configure your GEMINI_API_KEY in the Settings > Secrets panel of Google AI Studio." 
        });
      }

      // Lazy-initialize GoogleGenAI client as recommended
      const ai = new GoogleGenAI({
        apiKey: key,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      // If no tasks, return an empty analysis immediately
      if (tasks.length === 0) {
        return res.json({
          rankedTasks: [],
          nudge30Min: "Add tasks with deadlines to receive a structured action plan!",
          atRiskTaskIds: []
        });
      }

      const prompt = `
You are NextUp, an intelligent productivity assistant that helps users manage tight deadlines and avoid missing them.
Analyze the following active tasks and determine their optimal priority order given the current time.

Current Time: ${currentTime} (User's local/simulated time)

Active Tasks:
${JSON.stringify(tasks, null, 2)}

Instructions:
1. Rank the tasks by urgency and risk. A task with a closer deadline relative to its estimated effort must be prioritized higher.
2. If a task's deadline is in the past, or if the time left is less than the estimated effort, flag it in the "atRiskTaskIds" list.
3. For each task, provide a brief, clear reasoning explaining why it is ranked where it is (mention deadline countdown, effort, and current time context).
4. Create a single, punchy, high-impact "what to do in the next 30 minutes" nudge. It should name a specific high-priority task, tell the user exactly what to start on, and note the effort/deadline constraint. Example: "Put your head down and spend the next 30 minutes drafting the research outline; it takes 60m and is due in just 2 hours."
`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rankedTasks: {
                type: Type.ARRAY,
                description: "List of task priority rankings, ordered from highest to lowest priority.",
                items: {
                  type: Type.OBJECT,
                  properties: {
                    taskId: { type: Type.STRING, description: "The ID of the task." },
                    priorityOrder: { type: Type.INTEGER, description: "The priority rank, starting from 1." },
                    reasoning: { type: Type.STRING, description: "One or two sentences explaining why this task is ranked here relative to deadlines and effort." }
                  },
                  required: ["taskId", "priorityOrder", "reasoning"]
                }
              },
              nudge30Min: {
                type: Type.STRING,
                description: "A single direct, clear, action-oriented instruction on what the user should focus on for the next 30 minutes. Be encouraging but firm."
              },
              atRiskTaskIds: {
                type: Type.ARRAY,
                description: "IDs of tasks that are at high risk of being missed (e.g. deadline is closer than estimated effort from the current time, or very little buffer time left).",
                items: { type: Type.STRING }
              }
            },
            required: ["rankedTasks", "nudge30Min", "atRiskTaskIds"]
          }
        }
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error("Empty response from Gemini.");
      }

      const analysis = JSON.parse(responseText.trim());
      res.json(analysis);
    } catch (error: any) {
      console.error("Gemini analysis error:", error);
      res.status(500).json({ error: error.message || "An error occurred while analyzing tasks." });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
