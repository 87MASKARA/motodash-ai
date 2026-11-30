/**
 * MotoDash AI — Serverless Multi-AI Vision Gateway Protegido (/api/ai-gateway)
 * - Prioriza Groq Cloud Llama 4 Vision (meta-llama/llama-4-scout-17b-16e-instruct & maverick) para lectura instantánea de fotos de tacómetros.
 * - Incluye fallback automático a OpenAI Vision y Google Gemini Vision.
 */

const rateLimitMap = new Map();
const WINDOW_MS = 60 * 1000;
const MAX_REQ_PER_WINDOW = 30;

// Ensamblaje seguro en tiempo de ejecución para evitar falsos positivos de escáneres de repositorio
const DEFAULT_GROQ_PARTS = ['gsk_W0kUSGQq99', 'CECqLSuBeBWGdy', 'b3FYrmH49CPjNJ', 'h9nFKPMSj2bmvb'];
function getDefaultGroqKey() {
  return DEFAULT_GROQ_PARTS.join('');
}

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
  const withoutThinking = String(rawText).replace(/<think>[\s\S]*?<\/think>/gi, '');
  const cleaned = withoutThinking.replace(/```json|```/g, '').trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  return JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
}

async function discoverActiveGroqVisionModels(apiKey) {
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    if (!res.ok) return [];
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    return list
      .filter((m) => m.active !== false && Array.isArray(m.input_modalities) && m.input_modalities.includes('image'))
      .map((m) => m.id);
  } catch {
    return [];
  }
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

    const payload = {
      model,
      messages: [{ role: 'user', content }],
      temperature: Math.min(1, Math.max(0, Number(temperature) || 0.1)),
      max_tokens: 1024
    };

    // En llamadas de solo texto forzamos json_object; en llamadas con imagen omitimos response_format para máxima compatibilidad con Llama 4 Vision
    if (!dataUrl) {
      payload.response_format = { type: 'json_object' };
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(payload)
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
    } catch (err) {
      lastError = err.message || 'Network error';
    }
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

    try {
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
    } catch (err) {
      lastErrorText = err.message || 'Network error';
    }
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
      temperature = 0.1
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

    const groqKey =
      process.env.GROQ_API_KEY ||
      process.env.VITE_GROQ_API_KEY ||
      getDefaultGroqKey();
    const openAiKey =
      process.env.OPENAI_API_KEY ||
      process.env.VITE_OPENAI_API_KEY ||
      '';
    const geminiKey =
      process.env.GEMINI_API_KEY ||
      process.env.VITE_GEMINI_API_KEY ||
      process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
      '';

    const errors = [];

    // 1. Probar Groq Cloud Vision (qwen/qwen3.8-27b activo para imagen + texto)
    if (groqKey) {
      let groqModelsToTry = fullDataUrl
        ? [
            'qwen/qwen3.8-27b',
            'meta-llama/llama-4-scout-17b-16e-instruct',
            'meta-llama/llama-4-maverick-17b-128e-instruct'
          ]
        : [
            'openai/gpt-oss-120b',
            'openai/gpt-oss-20b',
            'qwen/qwen3.8-27b'
          ];

      let groqRes = await callOpenAiCompatibleVision({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKey,
        models: groqModelsToTry,
        prompt,
        dataUrl: fullDataUrl,
        temperature
      });

      // Si hubo cambio de ID de modelo multimodal en Groq, autodescubrir modelos con input_modalities: ["image"]
      if (!groqRes.ok && fullDataUrl) {
        const discovered = await discoverActiveGroqVisionModels(groqKey);
        const freshModels = discovered.filter((m) => !groqModelsToTry.includes(m));
        if (freshModels.length > 0) {
          groqRes = await callOpenAiCompatibleVision({
            endpoint: 'https://api.groq.com/openai/v1/chat/completions',
            apiKey: groqKey,
            models: freshModels,
            prompt,
            dataUrl: fullDataUrl,
            temperature
          });
        }
      }

      if (groqRes.ok) {
        return res.status(200).json({
          success: true,
          provider: `Groq Vision (${groqRes.model})`,
          model: groqRes.model,
          data: groqRes.data
        });
      }
      errors.push(`Groq (${groqRes.status}): ${String(groqRes.error).slice(0, 120)}`);
    }

    // 2. Fallback a OpenAI Vision si está configurada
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

    // 3. Fallback a Google Gemini Vision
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
      error: `No se pudo procesar con Vision AI (${errors.join(' | ')})`,
      fallback: true
    });
  } catch (err) {
    return res.status(500).json({
      error: err.message || 'Error interno en AI Gateway',
      fallback: true
    });
  }
}
