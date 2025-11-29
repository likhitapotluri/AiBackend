import PDFParser from "pdf2json";
import OpenAI from "openai";
import fs from "fs/promises";
import path from "path";
import UserStats from "../models/UserStats.js";
import jwt from "jsonwebtoken";

// Initialize OpenAI client
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const ACCESS_TOKEN = process.env.ACCESS_TOKEN_SECRET;

// Extract text from PDF using pdf2json
async function extractPdfText(buffer) {
  return new Promise((resolve, reject) => {
    const pdfParser = new PDFParser();

    pdfParser.on("pdfParser_dataError", (err) => reject(err?.parserError ?? err));
    pdfParser.on("pdfParser_dataReady", (pdfData) => {
      // Robustly obtain pages from pdf2json output
      const pages = pdfData?.formImage?.Pages ?? pdfData?.Pages ?? [];

      if (!Array.isArray(pages) || pages.length === 0) {
        console.warn("pdf2json: no pages found in parsed data", {
          hasFormImage: !!pdfData?.formImage,
          hasPages: !!pdfData?.Pages,
          pdfDataKeys: Object.keys(pdfData || {}),
        });
        // Reject with Error so caller can handle HTTP response
        return reject(new Error("Unable to extract pages from PDF"));
      }

      // Tolerant text extraction: handle missing fields safely
      const extractTextFromPage = (page) => {
        if (!page || !Array.isArray(page.Texts)) return "";
        const parts = [];
        for (const txtObj of page.Texts) {
          // txtObj.R may be an array of fragments, each with a T token; gracefully handle absent fields
          const fragments = Array.isArray(txtObj.R) ? txtObj.R : [txtObj.R].filter(Boolean);
          for (const frag of fragments) {
            try {
              if (frag && typeof frag.T === "string") {
                parts.push(decodeURIComponent(frag.T));
              }
            } catch (e) {
              // ignore decode errors for a fragment
            }
          }
        }
        return parts.join(" ");
      };

      // Build full text
      const fullText = pages.map(extractTextFromPage).filter(Boolean).join("\n\n");

      if (!fullText.trim()) {
        console.warn("pdf2json: extracted text is empty after parsing pages");
        return reject(new Error("No readable text extracted from PDF"));
      }

      resolve(fullText.trim());
    });

    pdfParser.parseBuffer(buffer);
  });
}

// small helper
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Technical keyword list (narrower, less ambiguous)
const TECH_KEYWORDS = [
  "algorithm", "analysis", "architecture", "artificial intelligence", "automation", "accuracy",
  "actuator", "API", "API key", "app", "application", "arduino", "array", "authentication", "authorization",
  "backend", "bandwidth", "binary", "bot", "bug", "byte", "CAD", "circuit", "cloud", "cloud computing",
  "cluster", "code", "compiler", "computation", "computer", "configuration", "controller", "current",
  "data", "dataset", "database", "data science", "debug", "decision tree", "deep learning", "deployment",
  "design", "development", "device", "digital", "distributed", "DNS", "docker", "documentation", "domain",
  "download", "encryption", "engineering", "evaluation", "experiment", "feature", "firmware", "flask",
  "flowchart", "framework", "frontend", "function", "fusion", "GCP", "git", "github", "GPU", "graph", "graphQL",
  "hardware", "hash", "host", "HTTP", "HTTPS", "implementation", "inference", "information", "input",
  "interface", "internet", "IoT", "iteration", "Java", "JavaScript", "JSON", "kernel", "Kubernetes", "latency",
  "library", "Linux", "load balancer", "logic", "loss", "machine learning", "MATLAB", "matrix", "memory",
  "microcontroller", "microprocessor", "microservices", "model", "module", "MongoDB", "motor", "network",
  "neural network", "node", "NoSQL", "object", "optimization", "output", "parameter", "performance",
  "pipeline", "platform", "plot", "power", "probability", "process", "processing", "processor", "program",
  "programming", "prototype", "protocol", "Python", "query", "queue", "Raspberry Pi", "React", "regression",
  "repository", "request", "resource", "REST", "robotics", "router", "script", "security", "sensor", "server",
  "serverless", "simulation", "software", "source code", "SQL", "statistics", "storage", "structure", "syntax",
  "system", "TCP", "technology", "TensorFlow", "test", "testing", "throughput", "token", "training",
  "transistor", "transmission", "update", "upload", "URL", "user interface", "validation", "variable", "vector",
  "version", "virtual", "virtualization", "voltage", "web", "website", "wireless", "workflow", "XML",
  "performance metrics", "evaluation", "deep neural", "neural", "machine", "classification", "clustering",
  "feature extraction", "computer vision", "cloud storage", "inference", "computation graph",
  "GPU acceleration", "accuracy score", "precision", "recall", "F1 score", "model optimization",
  "model evaluation", "API endpoint", "container", "Dockerfile", "CI/CD", "DevOps", "build", "compile",
  "terminal", "CLI", "source", "repository", "framework", "pipeline", "scalability", "scalability testing",
  "load testing", "monitoring", "observability", "latency analysis", "throughput measurement",
  "architecture diagram", "UML", "microkernel", "design pattern", "multithreading", "concurrency",
  "parallelism", "cloud-native", "infrastructure", "deployment pipeline", "environment variables",
  "backend logic", "frontend design", "DOM", "HTML", "CSS", "RESTful", "API integration",
  "database schema", "SQL query", "index", "join", "relational", "normalization", "primary key",
  "foreign key", "transaction", "ACID", "query optimization", "data mining", "big data", "Hadoop",
  "Spark", "MapReduce", "distributed systems", "cluster management", "node communication",
  "container orchestration", "autoscaling", "error handling", "exception", "runtime", "compiler design",
  "interpreter", "garbage collection", "memory management", "variable scope", "recursion", "iteration",
  "search algorithm", "sorting algorithm", "time complexity", "space complexity", "Big O notation",
  "encryption algorithm", "cryptography", "hashing", "digital signature", "SSL", "TLS", "certificate",
  "firewall", "cybersecurity", "network security", "penetration testing", "vulnerability assessment",
  "authentication protocol", "OAuth", "JWT", "token-based auth", "password hashing", "bcrypt",
  "cloud deployment", "AWS", "Azure", "GCP", "Lambda", "EC2", "S3", "API Gateway", "DynamoDB",
  "load balancing", "reverse proxy", "CDN", "caching", "Redis", "RabbitMQ", "Kafka", "message queue",
  "event-driven", "streaming", "WebSocket", "MQTT", "IoT device", "firmware update", "embedded system",
  "C", "C++", "Java", "Python", "JavaScript", "TypeScript", "Go", "Rust", "PHP", "Swift", "Kotlin", "Dart",
  "mobile app", "Android", "iOS", "Flutter", "React Native", "build tools", "webpack", "babel",
  "UI/UX design", "responsive design", "accessibility", "usability", "testing", "unit test", "integration test",
  "end-to-end test", "Jest", "Mocha", "Cypress", "Selenium", "automation testing", "QA", "CI/CD pipeline",
  "GitHub Actions", "Jenkins", "Docker Compose", "Helm", "Kubernetes cluster", "Pod", "Namespace",
  "deployment YAML", "monitoring tools", "Prometheus", "Grafana", "ELK stack", "logging",
  "observability metrics", "error logs", "bug tracking", "Jira", "Agile", "Scrum", "sprint", "release",
  "version control", "commit", "branch", "merge", "pull request", "deployment pipeline",
  "cloud infrastructure", "server management", "networking", "DNS resolution", "IP address",
  "port", "socket", "packet", "latency", "throughput", "routing", "switch", "VLAN", "VPN", "SSH", "FTP",
  "HTTP request", "REST API", "JSON response", "middleware", "Express", "Flask", "FastAPI",
  "Django", "Spring Boot", "MVC", "ORM", "Sequelize", "SQLAlchemy", "Prisma", "database migration",
  "data model", "schema", "collection", "document", "CRUD operation", "POST", "GET", "PUT", "DELETE",
  "authentication middleware", "authorization guard", "access token", "refresh token", "JWT",
  "session management", "cookie", "CORS", "CSRF", "input validation", "error handling", "exception",
  "logging", "debugging", "performance optimization", "scalability", "load balancing", "caching",
  "Docker", "containerization", "orchestration", "Kubernetes", "Helm", "CI/CD", "deployment", "monitoring",
  "infrastructure as code", "Terraform", "Ansible", "cloud-native application", "microservices architecture",
  "distributed tracing", "APM", "serverless functions", "Lambda", "edge computing", "AI", "ML", "NLP",
  "computer vision", "reinforcement learning", "model training", "dataset preparation",
  "feature engineering", "data preprocessing", "model evaluation", "overfitting", "underfitting",
  "gradient descent", "backpropagation", "loss function", "optimizer", "learning rate", "batch size",
  "epoch", "inference", "model deployment", "model serving", "ONNX", "TensorRT", "TorchScript",
  "Flask API", "FastAPI server", "REST endpoint", "frontend integration", "React app", "Next.js",
  "Vite", "Tailwind CSS", "UI components", "state management", "Redux", "Zustand", "hooks",
  "context API", "component lifecycle", "props", "state", "virtual DOM", "rendering", "hydration",
  "build optimization", "bundle size", "API integration", "authentication flow", "token refresh",
  "secure storage", "local storage", "session storage", "environment variables", ".env", "proxy",
  "reverse proxy", "Nginx", "load balancer", "SSL certificate", "domain configuration", "CI pipeline",
  "error logs", "metrics", "analytics", "SEO", "performance report", "lighthouse", "optimization",
  "service worker", "PWA", "caching strategy", "lazy loading", "code splitting", "tree shaking"
];

function countKeywordHits(text) {
  if (!text) return 0;
  const lower = text.toLowerCase();
  let count = 0;
  for (const kw of TECH_KEYWORDS) {
    const re = new RegExp(`\\b${kw.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\b`, "g");
    const matches = lower.match(re);
    if (matches) count += matches.length;
  }
  return count;
}

// --- new helper prompt builders ---
function makeImagePrompt(summary) {
  // concise, descriptive prompt for image model (no text overlays)
  return `High-quality illustration (no text) that visualizes the following technical concept for a technical audience. Use a clear, modern, professional style:\n\n${summary}`;
}

function makeVideoPrompt(summary, seconds) {
  return `Create a short cinematic video (no text overlays) that visually represents this technical concept for a technical audience. 
- Total duration MUST be exactly ${seconds} seconds.  
- Include a single continuous audio track whose length exactly matches ${seconds} seconds (do not truncate or cut the audio). If necessary, pad with a seamless ambient loop so the audio equals the video length. Do NOT include abrupt cuts or silence before the end.  
- Voiceover must fit entirely within ${seconds} seconds and not be cut off.  
- Visuals: show only content directly related to the technical summary. Visuals must map to different aspects of the summary. 
- Use a clear, modern, professional technical aesthetic. Prefer motion that emphasizes clarity (smooth transitions, simple camera moves). No text overlays or logos. No watermarks.  
- Output: prioritize timing—ensure the audio aligns to each second/scene boundary so audio elements are not cut. Keep the prompt succinct and focused on generating audio and per-second frames.

Summary:
${summary}
`;
}

// MAIN CONTROLLER
export const summarizePdf = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No PDF uploaded" });
    }

    if (req.file.mimetype !== "application/pdf") {
      return res.status(400).json({ message: "Uploaded file must be a PDF" });
    }

    // --- obtain authenticated user id from Bearer token (if provided) ---
    let userId = null;
    try {
      const authHeader = req.headers?.authorization;
      const token =
        authHeader && authHeader.startsWith("Bearer ")
          ? authHeader.split(" ")[1]
          : req.cookies?.accessToken ?? req.body?.access_token ?? null;

      if (token && ACCESS_TOKEN) {
        try {
          const decoded = jwt.verify(token, ACCESS_TOKEN);
          userId = decoded?.id ?? null;
        } catch (e) {
          userId = null;
        }
      }
    } catch (e) {
      userId = null;
    }

    // background increment of filesUploaded for authenticated users
    (async () => {
      try {
        if (!userId) return;
        await UserStats.findOneAndUpdate(
          { userId },
          { $inc: { filesUploaded: 1 } },
          { upsert: true }
        );
      } catch (e) {
        console.warn("Failed to increment filesUploaded:", e?.message ?? e);
      }
    })();

    // Step 1: Extract PDF text
    let text;
    try {
      text = await extractPdfText(req.file.buffer);
    } catch (err) {
      return res.status(500).json({
        message: "Failed to extract text from PDF",
        error: err.message,
      });
    }

    if (!text || text.length < 10) {
      return res.status(400).json({
        message: "PDF contains no readable text (may be scanned).",
      });
    }

    // Step 1b: Simple keyword heuristic: tech if >= 3 hits
    const keywordHits = countKeywordHits(text);
    const KEYWORD_THRESHOLD = 3;
    const isTechnical = keywordHits >= KEYWORD_THRESHOLD;

    if (!isTechnical) {
      console.info("Rejected as non-technical:", { keywordHits });
      return res.status(200).json({
        message: "This PDF is NOT a technical document, kindly upload a technical PDF.",
        reason: `Keyword hits ${keywordHits} < ${KEYWORD_THRESHOLD}`,
      });
    }

    // --- NEW: require exactly two environment models (no fallbacks) ---
    const SUMMARY_MODEL = process.env.SUMMARY_MODEL;
    const IMAGE_MODEL = process.env.IMAGE_MODEL;
    const VIDEO_MODEL = process.env.VIDEO_MODEL;
    const VIDEO_SECONDS = parseInt(process.env.VIDEO_SECONDS, 10) || 4;
    if (!SUMMARY_MODEL || !IMAGE_MODEL || !VIDEO_MODEL) {
      console.error("Missing SUMMARY_MODEL, IMAGE_MODEL or VIDEO_MODEL environment variables");
      return res.status(500).json({
        message: "Server misconfiguration: SUMMARY_MODEL, IMAGE_MODEL and VIDEO_MODEL must be set",
      });
    }

    // Step 2: Summarize using the single configured summary model
    const summaryPrompt = `You are a strict assistant. Return ONLY a JSON object like:
{"summary": "..."}

Summarize the following technical text concisely (technical audience). Do NOT add commentary, do NOT include extra fields.

Text:
${text.slice(0, 50000)}
`;

    let summaryResultText = null;
    try {
      const chatResp = await openai.chat.completions.create({
        model: SUMMARY_MODEL,
        messages: [
          { role: "system", content: "You produce only JSON with a single key: summary" },
          { role: "user", content: summaryPrompt },
        ],
        max_tokens: 800,
        temperature: 0.2,
      });

      summaryResultText =
        chatResp?.choices?.[0]?.message?.content ??
        chatResp?.choices?.[0]?.text ??
        (typeof chatResp === "string" ? chatResp : null);

      if (!summaryResultText) {
        throw new Error("Empty response from OpenAI summarization");
      }
    } catch (err) {
      console.error("OpenAI summarization error:", err);
      return res.status(503).json({
        message: "OpenAI is temporarily unavailable. Please try again later.",
        error: err.message,
      });
    }

    // parse JSON object from model output
    let summary;
    try {
      const start = summaryResultText.indexOf("{");
      const end = summaryResultText.lastIndexOf("}");
      if (start === -1 || end === -1) throw new Error("No JSON found");
      const parsed = JSON.parse(summaryResultText.slice(start, end + 1));
      summary = parsed.summary;
      if (!summary) throw new Error("Missing summary field");
    } catch (err) {
      return res.status(500).json({
        message: "Summarization failed. Model returned invalid JSON.",
        rawOutput: summaryResultText,
      });
    }

    // Step 3: Generate image from summary using the single configured image model
    let imageUrl = null;
    let imageBase64 = null;
    // share prompt between image and video generation
    let imgPrompt = null;
    try {
      imgPrompt = makeImagePrompt(summary);

      const imgResp = await openai.images.generate({
        model: IMAGE_MODEL,
        prompt: imgPrompt,
        size: "1024x1024",
      });

      const imgData = imgResp?.data?.[0];

      let imageBuffer = null;
      if (imgData?.b64_json) {
        imageBuffer = Buffer.from(imgData.b64_json, "base64");
      } else if (imgData?.url) {
        try {
          const resp = await fetch(imgData.url);
          const arr = await resp.arrayBuffer();
          imageBuffer = Buffer.from(arr);
        } catch (fetchErr) {
        }
      }

      if (imageBuffer) {
        try {
          const uploadsRoot = path.join(process.cwd(), "uploads");
          const owner = userId ? String(userId) : "anonymous";
          const imagesFolder = path.join(uploadsRoot, owner, "images");
          await fs.mkdir(imagesFolder, { recursive: true });
          const fname = `${Date.now()}_image.png`;
          const outPath = path.join(imagesFolder, fname);
          await fs.writeFile(outPath, imageBuffer);
          imageUrl = `/uploads/${encodeURIComponent(owner)}/images/${encodeURIComponent(fname)}`;
          imageBase64 = `data:image/png;base64,${imageBuffer.toString("base64")}`;
        } catch (writeErr) {
          imageUrl =
            imgData?.url ??
            (imgData?.b64_json ? `data:image/png;base64,${imgData.b64_json}` : null);
          if (imgData?.b64_json) imageBase64 = `data:image/png;base64,${imgData.b64_json}`;
        }
      } else {
        imageUrl =
          imgData?.url ??
          (imgData?.b64_json ? `data:image/png;base64,${imgData.b64_json}` : null);
        if (imgData?.b64_json) imageBase64 = `data:image/png;base64,${imgData.b64_json}`;
      }
    } catch (e) {
      console.warn("Image generation failed:", e?.message ?? e);
      imageUrl = null;
      imageBase64 = null;
    }

    // Step 4: Generate video from the same prompt (optional; failures are non-fatal)
    let videoUrl = null;
    let videoBase64 = null;
    let videoPrompt= null;
    try {
      videoPrompt = makeVideoPrompt(summary, VIDEO_SECONDS);
      if (VIDEO_MODEL && videoPrompt) {
        // start video generation
        let video = await openai.videos.create({
          model: VIDEO_MODEL,
          prompt: videoPrompt,
          seconds: String(VIDEO_SECONDS),
          size: "1280x720",
        });

        // poll until done or failed
        while (video.status === "in_progress" || video.status === "queued") {
          await sleep(2000);
          video = await openai.videos.retrieve(video.id);
        }

        if (video.status === "failed") {
          throw new Error("Video generation failed");
        }

        const content = await openai.videos.downloadContent(video.id);
        const array = await content.arrayBuffer();
        const buffer = Buffer.from(array);

        try {
          const uploadsRoot = path.join(process.cwd(), "uploads");
          const owner = userId ? String(userId) : "anonymous";
          const videosFolder = path.join(uploadsRoot, owner, "videos");
          await fs.mkdir(videosFolder, { recursive: true });
          const fname = `${Date.now()}_video.mp4`;
          const outPath = path.join(videosFolder, fname);
          await fs.writeFile(outPath, buffer);
          videoUrl = `/uploads/${encodeURIComponent(owner)}/videos/${encodeURIComponent(fname)}`;
          videoBase64 = `data:video/mp4;base64,${buffer.toString("base64")}`;
        } catch (writeErr) {
          videoUrl = null;
          try {
            videoBase64 = `data:video/mp4;base64,${buffer.toString("base64")}`;
          } catch (e) {
            videoBase64 = null;
          }
        }
      }
    } catch (e) {
      console.warn("Video generation failed:", e?.message ?? e);
      videoUrl = null;
      videoBase64 = null;
    }

    // Save user history (non-blocking)
    (async () => {
      try {
        if (!userId) {
          try {
            const uploadsRoot = path.join(process.cwd(), "uploads");
            const userFolder = path.join(uploadsRoot, "anonymous");
            await fs.mkdir(userFolder, { recursive: true });
            const filename = req.file?.originalname ?? req.file?.filename ?? "uploaded.pdf";
            const safePdfName = `${Date.now()}_${filename.replace(/[^\w.\-]/g, "_")}`;
            const pdfPathOnDisk = path.join(userFolder, safePdfName);
            await fs.writeFile(pdfPathOnDisk, req.file.buffer);
          } catch (e) {
            /* ignore anonymous file save errors */
          }
          return;
        }

        const filename = req.file?.originalname ?? req.file?.filename ?? "uploaded.pdf";
        const size = req.file?.size ?? null;
        const mimeType = req.file?.mimetype ?? "application/pdf";

        let pdfUrl = null;
        try {
          const uploadsRoot = path.join(process.cwd(), "uploads");
          const userFolder = path.join(uploadsRoot, String(userId));
          await fs.mkdir(userFolder, { recursive: true });

          const safePdfName = `${Date.now()}_${filename.replace(/[^\w.\-]/g, "_")}`;
          const pdfPathOnDisk = path.join(userFolder, safePdfName);
          await fs.writeFile(pdfPathOnDisk, req.file.buffer);
          pdfUrl = `/uploads/${encodeURIComponent(String(userId))}/${encodeURIComponent(safePdfName)}`;
        } catch (writeErr) {
          pdfUrl = null;
        }

        const entry = {
          filename,
          summary,
          uploadedAt: new Date(),
          size,
          mimeType,
          pdfUrl,
          imageUrl,
          videoUrl,
        };

        const incObj = { totalSummaries: 1 };

        await UserStats.findOneAndUpdate(
          { userId },
          {
            $inc: incObj,
            $push: { history: { $each: [entry], $position: 0 } },
          },
          { upsert: true, new: true }
        );
      } catch (e) {
        console.warn("UserStats update failed:", e?.message ?? e);
      }
    })();

    // Return summary + base64 image/video (history will keep upload paths)
    return res.json({ summary, imageBase64, videoBase64 });
  } catch (err) {
    console.error("Summarize error:", err);
    return res.status(500).json({
      message: "Internal server error",
      error: err.message,
    });
  }
};