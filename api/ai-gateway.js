/**
 * MotoDash AI — Serverless Multi-AI Vision Gateway Protegido (/api/ai-gateway)
 * Soporta 3 proveedores de Inteligencia Artificial de Visión para leer fotos de tacómetros:
 * 1. Google Gemini Vision (gemini-2.5-flash, gemini-2.0-flash, gemini-1.5-flash) — Llave AIzaSy...
 * 2. Groq Cloud Llama Vision (meta-llama/llama-4-scout-17b-16e-instruct, llama-3.2-90b-vision-preview) — Llave gsk_... (100% Gratis)
 * 3. OpenAI Vision (gpt-4o-mini) — Llave sk-...
 * Acepta llave desde variables de entorno de Vercel o llave personalizada enviada por el usuario (customApiKey).
 */

const rateLimitMap = new Map();
const WINDOW_MS = 60 * 1000;
const MAX_REQ_PER_WINDOW = 30;

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) {
    rateLimitMap.set(ip, { start: now, count: 1 });
    return true;
  }
  if (entry.count >= MAX_REQ_PER_WINDOW) {
    return false;
  }
  entry.count += 1;
  return true;
}

function parseJsonFromAiText(rawText = '{}') {
  const cleaned = String(rawText).replace(/```json|```/g, '').trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  return JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
}

async function callOpenAiCompatibleVision({ endpoint, apiKey, models, prompt, dataUrl, temperature }) {
  let lastError = '';
  let lastStatus = 500;

  for (const model of models) {
    const content = [{ type: 'text', text: prompt }];
    if (dataUrl) {
      content.push({
        type: 'image_url',
        image_url: { url: dataUrl }
      });
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content }],
        temperature: Math.min(1, Math.max(0, Number(temperature) || 0.1)),
        max_tokens: 1024,
        response_format: { type: 'json_object' }
      })
    });

    if (!res.ok) {
      lastStatus = res.status;
      lastError = await res.text().catch(() => '');
      continue;
    }

    const data = await res.json();
    const rawText = data?.choices?.[0]?.message?.content || '{}';
    const parsed = parseJsonFromAiText(rawText);
    return { ok: true, model, data: parsed };
  }

  return { ok: false, status: lastStatus, error: lastError };
}

async function callGeminiVision({ apiKey, prompt, cleanBase64, mimeType, temperature }) {
  const parts = [{ text: prompt.slice(0, 5500) }];
  if (cleanBase64) {
    parts.push({
      inline_data: {
        mime_type: mimeType,
        data: cleanBase64
      }
    });
  }

  const modelsToTry = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
  let lastStatus = 500;
  let lastErrorText = '';

  for (const modelName of modelsToTry) {
    const generationConfig = {
      temperature: Math.min(1, Math.max(0, Number(temperature) || 0.15)),
      maxOutputTokens: 1024,
      responseMimeType: 'application/json'
    };
    if (modelName.startsWith('gemini-2.5')) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig
        })
      }
    );

    if (!response.ok) {
      lastStatus = response.status;
      lastErrorText = await response.text().catch(() => '');
      continue;
    }

    const result = await response.json();
    const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = parseJsonFromAiText(rawText);

    return { ok: true, model: modelName, data: parsed };
  }

  return { ok: false, status: lastStatus, error: lastErrorText };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const clientIp =
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';

  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({
      error: 'Demasiadas consultas seguidas. Espera 1 minuto.',
      fallback: true
    });
  }

  try {
    const {
      prompt,
      base64Image,
      mimeType = 'image/jpeg',
      temperature = 0.15,
      customApiKey = ''
    } = req.body || {};

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Prompt requerido' });
    }

    let cleanBase64 = null;
    let fullDataUrl = null;
    if (base64Image && typeof base64Image === 'string') {
      if (base64Image.length > 4000000) {
        return res.status(413).json({ error: 'Imagen demasiado grande', fallback: true });
      }
      cleanBase64 = base64Image.includes(',') ? base64Image.split(',')[1] : base64Image;
      fullDataUrl = base64Image.startsWith('data:') ? base64Image : `data:${mimeType};base64,${cleanBase64}`;
    }

    const userKey = String(customApiKey || '').trim();
    const groqKey =
      (userKey.startsWith('gsk_') ? userKey : '') ||
      process.env.GROQ_API_KEY ||
      process.env.VITE_GROQ_API_KEY ||
      '';
    const openAiKey =
      (userKey.startsWith('sk-') ? userKey : '') ||
      process.env.OPENAI_API_KEY ||
      process.env.VITE_OPENAI_API_KEY ||
      '';
    const geminiKey =
      (userKey.startsWith('AIza') ? userKey : '') ||
      process.env.GEMINI_API_KEY ||
      process.env.VITE_GEMINI_API_KEY ||
      process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
      '';

    const errors = [];

    // 1. Si hay llave Groq (gsk_...), probar primero Groq Llama 4 / Llama 3.2 Vision (Ultra rápido y gratis)
    if (groqKey) {
      const groqRes = await callOpenAiCompatibleVision({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKey,
        models: [
          'meta-llama/llama-4-scout-17b-16e-instruct',
          'meta-llama/llama-4-maverick-17b-128e-instruct',
          'llama-3.2-90b-vision-preview',
          'llama-3.2-11b-vision-preview'
        ],
        prompt,
        dataUrl: fullDataUrl,
        temperature
      });
      if (groqRes.ok) {
        return res.status(200).json({
          success: true,
          provider: 'Groq Llama Vision',
          model: groqRes.model,
          data: groqRes.data
        });
      }
      errors.push(`Groq (${groqRes.status}): ${String(groqRes.error).slice(0, 120)}`);
    }

    // 2. Si hay llave OpenAI (sk-...), probar GPT-4o-mini Vision
    if (openAiKey) {
      const oaiRes = await callOpenAiCompatibleVision({
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: openAiKey,
        models: ['gpt-4o-mini', 'gpt-4o'],
        prompt,
        dataUrl: fullDataUrl,
        temperature
      });
      if (oaiRes.ok) {
        return res.status(200).json({
          success: true,
          provider: 'OpenAI Vision',
          model: oaiRes.model,
          data: oaiRes.data
        });
      }
      errors.push(`OpenAI (${oaiRes.status}): ${String(oaiRes.error).slice(0, 120)}`);
    }

    // 3. Probar Google Gemini Vision (AIzaSy...)
    if (geminiKey) {
      const gemRes = await callGeminiVision({
        apiKey: geminiKey,
        prompt,
        cleanBase64,
        mimeType,
        temperature
      });
      if (gemRes.ok) {
        return res.status(200).json({
          success: true,
          provider: 'Google Gemini Vision',
          model: gemRes.model,
          data: gemRes.data
        });
      }
      errors.push(`Gemini (${gemRes.status}): ${String(gemRes.error).slice(0, 120)}`);
    }

    return res.status(503).json({
      error: errors.length > 0
        ? `Las llaves IA devolvieron error (${errors.join(' | ')}). La llave actual de Gemini en el servidor fue bloqueada (403 ACCESS_DENIED). Configura una nueva llave de Gemini o Groq.`
        : 'Ninguna llave IA (GEMINI_API_KEY, GROQ_API_KEY u OPENAI_API_KEY) está activa.',
      keyRevoked: errors.some((e) => e.includes('403')),
      fallback: true
    });
  } catch (err) {
    return res.status(500).json({
      error: err.message || 'Error interno en AI Gateway',
      fallback: true
    });
  }
}
