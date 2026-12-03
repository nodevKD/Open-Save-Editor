import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface GroundingLink {
  title: string;
  url: string;
}

function extractGroundingLinks(response: unknown): GroundingLink[] {
  const candidate = (response as { candidates?: Array<{ groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }> })
    ?.candidates?.[0];
  const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const links: GroundingLink[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    links.push({
      title: chunk.web?.title?.trim() || uri,
      url: uri,
    });
  }
  return links;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, mode: IS_PROD ? 'production' : 'development' });
  });

  app.post('/api/ai/research', async (req: Request, res: Response) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const platformFilter = typeof req.body?.platform === 'string' ? req.body.platform.trim() : 'All Platforms';

    if (!query || query.length < 3 || query.length > 500) {
      res.status(400).json({ error: 'Please provide a search query between 3 and 500 characters.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Local offline save inspection and editing continue to work normally.',
      });
      return;
    }

    try {
      const prompt = [
        `Research documented, reputable open-source game save tools, cross-platform save converters, archive extractors, and format specifications relevant to: "${query}".`,
        `Target platform scope: ${platformFilter}.`,
        'Focus on:',
        '1. Verified open-source tools, libraries, and cross-platform integration workflows (e.g., Steam/PC, Switch, PlayStation, Xbox, mobile containers, checksum tools).',
        '2. Compression or encrypted archive standards if applicable (e.g., zlib, LZ4, AES-GCM, XOR, GVAS, SQLite, JSON, INI) — never advise bypassing DRM or online anti-cheat.',
        '3. Practical guidance on how a developer can author an isolated Open Save Studio plugin for a documented format.',
        'Be honest when a format is undocumented or proprietary. Do not fabricate tool names or compatibility.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are a careful reverse-engineering and cross-platform save-format research assistant for Open Save Studio. Prioritize factual accuracy, open-source tooling, user privacy, and honest reporting of format limitations.',
        },
      });

      const sources = extractGroundingLinks(response);
      res.json({
        answer: response.text ?? 'No research summary was returned.',
        sources,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to query Gemini Search Grounding.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/analyze', async (req: Request, res: Response) => {
    const snippet = typeof req.body?.snippet === 'string' ? req.body.snippet.trim() : '';
    const fileExtension = typeof req.body?.fileExtension === 'string' ? req.body.fileExtension.trim().slice(0, 24) : '';
    const goal = typeof req.body?.goal === 'string' ? req.body.goal.trim().slice(0, 300) : 'Identify structure, encoding, and draft a plugin template';

    if (!snippet || snippet.length < 4 || snippet.length > 8000) {
      res.status(400).json({
        error: 'Provide a redacted header/hex or structure snippet between 4 and 8,000 characters.',
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Local offline save inspection and editing continue to work normally.',
      });
      return;
    }

    try {
      const prompt = [
        'Analyze the following user-provided, redacted save file header/hex/text snippet for Open Save Studio.',
        `Reported extension: ${fileExtension || '(unspecified)'}`,
        `User goal: ${goal}`,
        '',
        'Snippet:',
        '```',
        snippet,
        '```',
        '',
        'Provide:',
        '1. **Format & Container Indicators**: Magic bytes, text vs binary structure, endianness cues, compression/encryption signatures (e.g., zlib 78 9C, GZip 1F 8B, SQLite, JSON, INI, or high-entropy AES/encrypted archive indicators).',
        '2. **Checksum / Integrity Clues**: Potential CRC-32, SHA-256, Adler-32, or length-prefix fields to verify.',
        '3. **Decode / Encode Strategy & Caveats**: What cannot be determined from the snippet alone (never guess unknown fields).',
        '4. **Starter Open Save Studio Plugin Skeleton**: A concise TypeScript `SaveFormatPlugin` scaffold (`detect`, `parse`, `validateField`, `serialize`, `verifyIntegrity`) marked as `Template` status.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          systemInstruction:
            'You are a careful binary & text save-format analyst for Open Save Studio. Explain clearly for non-experts while remaining technically rigorous. Never claim certainty where bytes are ambiguous, and always remind users to test on backups.',
        },
      });

      res.json({
        analysis: response.text ?? 'No analysis returned.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to analyze format snippet.';
      res.status(502).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true' ? { server: httpServer } : false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Open Save Studio server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
