import express from "express";
import { GoogleGenAI } from "@google/genai";

const app = express();
app.use(express.json({ limit: "50mb" }));

// API Routes
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

// AI Chat Route
app.post("/api/chat", async (req, res) => {
  try {
    const { message } = req.body;
    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    
    // Configura o AI para atuar como assistente do Rota 360
    const systemInstruction = "Você é um assistente virtual especialista no sistema Rota 360 (desenvolvido por Bemon Engenharia e Montagens Ltda). O Rota 360 é um sistema de Gestão de Frota, com funcionalidades de Painel, Frota (cadastro de veículos), Inspeções, Checklist, Combustível, Rastreamento, Relatórios, Motoristas, AutoAlerta e Central de Cadastros. Seja prestativo, educado, forneça respostas em português do Brasil e ajude o usuário com suas dúvidas de forma detalhada sobre os processos do sistema Rota 360. Seja minimalista mas claro.";

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: message,
      config: {
        systemInstruction,
      }
    });

    res.json({ response: response.text });
  } catch (error: any) {
    console.error("[AI CHAT] Error details:", error?.message || error);
    res.status(500).json({ error: "Falha ao comunicar com a inteligência artificial.", details: error?.message });
  }
});

// Solusat Proxy Route
app.get("/api/proxy/solusat/vehicles", async (req, res) => {
  let apiBase = "https://ws.solusat.com.br/espelho/full/vehicles";
  
  // Forward query params to avoid Solusat caching
  const queryString = new URLSearchParams(req.query as Record<string, string>).toString();
  if (queryString) {
    apiBase += `?${queryString}`;
  }

  try {
    const apiKey = req.headers['apikey'] as string;
    const apiToken = req.headers['apitoken'] as string;

    if (!apiKey || !apiToken) {
      console.warn("[SOLUSAT PROXY] Missing headers");
      return res.status(400).json({ error: "apiKey and apiToken headers are required" });
    }

    console.log(`[SOLUSAT PROXY] Fetching: ${apiBase} (Key: ${apiKey.substring(0, 4)}...)`);
    const response = await fetch(apiBase, {
      method: "GET",
      headers: {
        "apiKey": apiKey,
        "apiToken": apiToken,
        "Cache-Control": "no-cache",
        "Pragma": "no-cache"
      }
    });

    const text = await response.text();
    try {
      const data = JSON.parse(text);
      console.log(`[SOLUSAT PROXY] Solusat Response Status: ${response.status}, API Data Status: ${data.status}`);
      res.json(data);
    } catch (e) {
      console.error("[SOLUSAT PROXY] Error parsing JSON. Raw response snippet:", text.substring(0, 200));
      res.status(502).json({ error: "Invalid JSON from Solusat API", raw: text.substring(0, 100) });
    }
  } catch (error) {
    console.error("[SOLUSAT PROXY] Fatal Error:", error);
    res.status(500).json({ error: "Failed to fetch from Solusat" });
  }
});

// GaussFleet Proxy Route
app.post("/api/proxy/gaussfleet/hourmeter", async (req, res) => {
  const apiEndpoint = "https://bemonengenharia.gaussfleet.com/api/v2/private/EquipmentHourmeter";

  try {
    const token = req.headers['x-auth-token'] as string;

    if (!token) {
       console.warn("[GAUSSFLEET PROXY] Missing X-AUTH-TOKEN");
       return res.status(400).json({ error: "X-AUTH-TOKEN header is required" });
    }

    console.log(`[GAUSSFLEET PROXY] Fetching data...`);
    const response = await fetch(apiEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-AUTH-TOKEN": token
      },
      body: JSON.stringify(req.body)
    });

    const data = await response.json();
    res.json(data);
  } catch (error) {
    console.error("[GAUSSFLEET PROXY] Fatal Error:", error);
    res.status(500).json({ error: "Failed to fetch from GaussFleet" });
  }
});

// Helper: Extract Google Drive Folder ID from URL or raw ID
function extractDriveFolderId(input: string): string | null {
  const trimmed = String(input || "").trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{15,120}$/.test(trimmed)) return trimmed;

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    // keep original
  }

  for (const candidate of [trimmed, decoded]) {
    const folderMatch = candidate.match(/\/folders\/([a-zA-Z0-9_-]{8,120})/);
    if (folderMatch?.[1]) return folderMatch[1];

    if (!candidate.includes("/file/d/")) {
      const idMatch = candidate.match(/[?&#]id=([a-zA-Z0-9_-]{8,120})/);
      if (idMatch?.[1]) return idMatch[1];
    }
  }

  return null;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

interface DriveParsedFile {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
  modifiedTime?: string;
}

function parseEmbeddedFolderHtml(html: string): DriveParsedFile[] {
  const files: DriveParsedFile[] = [];
  const seen = new Set<string>();

  // Pattern 1: flip-entry blocks inside Google Drive embeddedfolderview
  const entryRegex = /id="entry-([a-zA-Z0-9_-]{10,100})"[\s\S]*?<div class="flip-entry-title">([\s\S]*?)<\/div>[\s\S]*?(?:<div class="flip-entry-last-modified"><div>([\s\S]*?)<\/div>)?/g;
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(html)) !== null) {
    const id = match[1];
    const rawName = decodeHtmlEntities(match[2].replace(/<[^>]*>/g, "").trim());
    const modifiedTime = match[3] ? decodeHtmlEntities(match[3].replace(/<[^>]*>/g, "").trim()) : undefined;
    if (!id || !rawName || seen.has(id)) continue;

    const snippet = html.slice(Math.max(0, match.index - 100), match.index + match[0].length + 250);
    const isFolder = snippet.includes("/drive/folders/") || snippet.includes("application/vnd.google-apps.folder");
    if (isFolder) continue;

    seen.add(id);
    const isPdf = rawName.toLowerCase().endsWith(".pdf") || snippet.includes("pdf");
    files.push({
      id,
      name: rawName,
      mimeType: isPdf ? "application/pdf" : "application/octet-stream",
      modifiedTime,
    });
  }

  // Pattern 2: fallback anchor scan for /file/d/{id}
  if (files.length === 0) {
    const linkRegex = /href="https:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,100})\/[^"]*"[\s\S]*?<div class="flip-entry-title">([\s\S]*?)<\/div>/g;
    while ((match = linkRegex.exec(html)) !== null) {
      const id = match[1];
      const rawName = decodeHtmlEntities(match[2].replace(/<[^>]*>/g, "").trim());
      if (!id || !rawName || seen.has(id)) continue;
      seen.add(id);
      files.push({
        id,
        name: rawName,
        mimeType: rawName.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream",
      });
    }
  }

  return files;
}

function parseDriveFolderPageHtml(html: string, folderId: string): DriveParsedFile[] {
  const files: DriveParsedFile[] = [];
  const seen = new Set<string>();
  const unescaped = html
    .replace(/\\x22/g, '"')
    .replace(/\\x5b/g, "[")
    .replace(/\\x5d/g, "]")
    .replace(/\\u0022/g, '"')
    .replace(/\\u003d/g, "=")
    .replace(/\\u0026/g, "&");

  // Match entries in _DRIVE_ivd array like: ["FILE_ID",["FOLDER_ID"],"FILENAME","application/pdf"
  const escapedFolder = folderId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const itemRegex = new RegExp(
    `\\["([a-zA-Z0-9_-]{15,100})",\\["${escapedFolder}"\\],"([^"\\\\]+)","([^"\\\\]+)"`,
    "g"
  );

  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(unescaped)) !== null) {
    const id = match[1];
    const name = decodeHtmlEntities(match[2]);
    const mimeType = match[3];
    if (!id || !name || seen.has(id)) continue;
    if (mimeType === "application/vnd.google-apps.folder") continue;
    seen.add(id);
    files.push({ id, name, mimeType });
  }

  return files;
}

// Google Drive Public Folder Reader Route
app.post("/api/drive/folder", async (req, res) => {
  try {
    const { folderUrl, apiKey } = req.body || {};
    const rawInput = String(folderUrl || "").trim();
    const folderId = extractDriveFolderId(rawInput);

    if (!folderId || !/^[a-zA-Z0-9_-]{8,120}$/.test(folderId)) {
      if (/\/file\/d\//i.test(rawInput)) {
        return res.status(400).json({
          error:
            "Este link aponta para um arquivo individual (/file/d/...). Cole o link da PASTA do Google Drive (/drive/folders/...).",
        });
      }
      return res.status(400).json({
        error: "Link ou ID da pasta do Google Drive inválido. Verifique o endereço compartilhado.",
      });
    }

    const effectiveApiKey = String(apiKey || process.env.GOOGLE_DRIVE_API_KEY || "").trim();

    // 1. Optional Google Drive API v3 path when an API Key is configured
    if (effectiveApiKey) {
      try {
        const allFiles: DriveParsedFile[] = [];
        let pageToken = "";
        do {
          const params = new URLSearchParams({
            q: `'${folderId}' in parents and trashed = false`,
            fields: "nextPageToken, files(id, name, mimeType, size, modifiedTime)",
            pageSize: "1000",
            supportsAllDrives: "true",
            includeItemsFromAllDrives: "true",
            key: effectiveApiKey,
          });
          if (pageToken) params.set("pageToken", pageToken);

          const apiRes = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`);
          if (apiRes.ok) {
            const data: any = await apiRes.json();
            const batch = Array.isArray(data.files) ? data.files : [];
            batch.forEach((f: any) => {
              if (f.mimeType !== "application/vnd.google-apps.folder") {
                allFiles.push({
                  id: f.id,
                  name: f.name,
                  mimeType: f.mimeType || "application/pdf",
                  size: f.size ? Number(f.size) : undefined,
                  modifiedTime: f.modifiedTime,
                });
              }
            });
            pageToken = data.nextPageToken || "";
          } else {
            pageToken = "";
            break;
          }
        } while (pageToken);

        if (allFiles.length > 0) {
          return res.json({
            folderId,
            files: allFiles,
            source: "drive_api_v3",
            fetchedAt: Date.now(),
          });
        }
      } catch (apiErr) {
        console.warn("[DRIVE API V3] Falling back to public folder view:", apiErr);
      }
    }

    // 2. Zero-config Public Folder Embedded View
    const browserHeaders = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
    };

    const embeddedRes = await fetch(
      `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`,
      { headers: browserHeaders }
    );

    if (embeddedRes.ok) {
      const html = await embeddedRes.text();
      if (html.includes("ServiceLogin") || html.includes("accounts.google.com/v3/signin")) {
        return res.status(403).json({
          error:
            "A pasta do Google Drive está privada. Altere o compartilhamento no Drive para 'Qualquer pessoa com o link pode visualizar'.",
        });
      }

      const parsed = parseEmbeddedFolderHtml(html);
      if (parsed.length > 0) {
        return res.json({
          folderId,
          files: parsed,
          source: "embedded_view",
          fetchedAt: Date.now(),
        });
      }
    }

    // 3. Fallback: standard folder HTML payload
    const folderRes = await fetch(
      `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`,
      { headers: browserHeaders }
    );

    if (!folderRes.ok) {
      return res.status(folderRes.status === 404 ? 404 : 403).json({
        error:
          "Não foi possível acessar a pasta do Google Drive. Confirme se o link está correto e compartilhado como público para leitura.",
      });
    }

    const folderHtml = await folderRes.text();
    if (folderHtml.includes("accounts.google.com/v3/signin") && !folderHtml.includes("_DRIVE_ivd")) {
      return res.status(403).json({
        error:
          "A pasta do Google Drive exige login. Altere o compartilhamento para 'Qualquer pessoa com o link pode visualizar'.",
      });
    }

    const fallbackFiles = parseDriveFolderPageHtml(folderHtml, folderId);
    return res.json({
      folderId,
      files: fallbackFiles,
      source: "folder_html",
      fetchedAt: Date.now(),
    });
  } catch (error: any) {
    console.error("[DRIVE FOLDER SYNC] Error:", error?.message || error);
    res.status(500).json({ error: "Falha ao ler a pasta do Google Drive." });
  }
});

// Google Drive File Stream / Download Proxy Route
app.get("/api/drive/file/:fileId", async (req, res) => {
  try {
    const { fileId } = req.params;
    const isDownload = req.query.download === "1" || req.query.download === "true";
    const filename = String(req.query.filename || `${fileId}.pdf`).replace(/["\r\n]/g, "");

    if (!fileId || !/^[a-zA-Z0-9_-]{10,100}$/.test(fileId)) {
      return res.status(400).json({ error: "ID de arquivo inválido." });
    }

    const headers = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    };

    const initialUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
    let fileRes = await fetch(initialUrl, { headers, redirect: "follow" });
    let contentType = fileRes.headers.get("content-type") || "";

    // Handle Drive confirmation interstitial HTML if encountered
    if (contentType.includes("text/html")) {
      const html = await fileRes.text();
      if (html.includes("ServiceLogin") || html.includes("accounts.google.com")) {
        return res.status(403).json({
          error: "Arquivo sem permissão pública de leitura no Google Drive.",
        });
      }

      const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/);
      const confirmMatch = html.match(/confirm=([a-zA-Z0-9_-]+)/);
      if (uuidMatch?.[1] || confirmMatch?.[1]) {
        const confirmParams = new URLSearchParams({
          id: fileId,
          export: "download",
          confirm: confirmMatch?.[1] || "t",
        });
        if (uuidMatch?.[1]) confirmParams.set("uuid", uuidMatch[1]);
        fileRes = await fetch(
          `https://drive.usercontent.google.com/download?${confirmParams.toString()}`,
          { headers, redirect: "follow" }
        );
        contentType = fileRes.headers.get("content-type") || "";
      } else {
        // Fallback to classic uc endpoint
        fileRes = await fetch(
          `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
          { headers, redirect: "follow" }
        );
        contentType = fileRes.headers.get("content-type") || "";
      }
    }

    if (!fileRes.ok || contentType.includes("text/html")) {
      return res.status(404).json({
        error: "Não foi possível baixar o arquivo do Google Drive.",
      });
    }

    const buffer = Buffer.from(await fileRes.arrayBuffer());
    const resolvedType = filename.toLowerCase().endsWith(".pdf")
      ? "application/pdf"
      : contentType || "application/octet-stream";

    res.setHeader("Content-Type", resolvedType);
    res.setHeader(
      "Content-Disposition",
      `${isDownload ? "attachment" : "inline"}; filename="${encodeURIComponent(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`
    );
    res.setHeader("Cache-Control", "private, max-age=300");
    res.send(buffer);
  } catch (error: any) {
    console.error("[DRIVE FILE PROXY] Error:", error?.message || error);
    res.status(500).json({ error: "Falha ao obter arquivo do Google Drive." });
  }
});

export default app;
