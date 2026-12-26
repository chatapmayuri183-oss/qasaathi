// One interface for every LLM provider. Switch providers in backend/.env without touching other code.
import { HttpError } from '../utils/http.js';

// Read at call time, so .env changes apply after a restart and tests can point at a fake server.
const env = (key, fallback = '') => process.env[key]?.trim() || fallback;
const TIMEOUT_MS = 90_000;

export const PROVIDERS = {
  groq: {
    label: 'Groq',
    keyName: 'GROQ_API_KEY',
    model: () => env('GROQ_MODEL', 'openai/gpt-oss-120b'),
    call: callGroq,
  },
  gemini: {
    label: 'Google Gemini',
    keyName: 'GEMINI_API_KEY',
    model: () => env('GEMINI_MODEL', 'gemini-3.5-flash-lite'),
    call: callGemini,
  },
  ollama: {
    label: 'Ollama (local)',
    keyName: null,
    model: () => env('OLLAMA_MODEL', 'llama3.2'),
    call: callOllama,
  },
};

function check(name) {
  if (!name) return { configured: false, reason: 'AI_PROVIDER is not set in backend/.env' };
  const provider = PROVIDERS[name];
  if (!provider) return { configured: false, reason: `Unknown AI_PROVIDER "${name}". Use groq, gemini or ollama.` };
  if (provider.keyName && !env(provider.keyName)) {
    return { configured: false, provider: name, label: provider.label, reason: `${provider.keyName} is not set in backend/.env` };
  }
  return { configured: true, provider: name, label: provider.label, model: provider.model() };
}

/** Safe to send to the browser: never includes keys. */
export function aiStatus() {
  const primary = check(env('AI_PROVIDER').toLowerCase());
  const fallbackName = env('AI_FALLBACK_PROVIDER').toLowerCase();
  const fallback = fallbackName && fallbackName !== primary.provider ? check(fallbackName) : null;
  return { ...primary, fallback: fallback?.configured ? { provider: fallback.provider, model: fallback.model } : null };
}

const providerError = (label, status, detail = '') => {
  if (status === 401 || status === 403) return new HttpError(502, `${label} rejected the API key. Check the key in backend/.env.`);
  if (status === 404) return new HttpError(502, `${label} does not know this model (it may have been retired). Run "npm run ai:check" to see the models your key can use, then update the model name in backend/.env. ${String(detail).slice(0, 200)}`.trim());
  if (status === 429) return new HttpError(429, `${label} rate limit reached (free tiers have limits). Wait a minute and try again.`);
  return new HttpError(502, `${label} returned an error (${status}). ${String(detail).slice(0, 200)}`.trim());
};

async function post(label, url, headers, body) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new HttpError(504, `${label} took longer than ${TIMEOUT_MS / 1000}s. Try a shorter request.`);
    throw new HttpError(503, `Could not reach ${label}. Check your internet connection${label.startsWith('Ollama') ? ' and that Ollama is running' : ''}.`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw providerError(label, res.status, data?.error?.message || data?.error);
  return data;
}

async function callGroq({ system, messages, json }) {
  const data = await post('Groq', `${env('GROQ_BASE_URL', 'https://api.groq.com/openai/v1')}/chat/completions`,
    { authorization: `Bearer ${env('GROQ_API_KEY')}` },
    {
      model: PROVIDERS.groq.model(),
      messages: [{ role: 'system', content: system }, ...messages],
      temperature: 0.3,
      max_tokens: 8000,
      ...(json && { response_format: { type: 'json_object' } }),
    });
  return {
    text: data?.choices?.[0]?.message?.content ?? '',
    usage: { input: data?.usage?.prompt_tokens, output: data?.usage?.completion_tokens },
  };
}

async function callGemini({ system, messages, json }) {
  const base = env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta');
  const data = await post('Google Gemini', `${base}/models/${encodeURIComponent(PROVIDERS.gemini.model())}:generateContent`,
    { 'x-goog-api-key': env('GEMINI_API_KEY') },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { temperature: 0.3, maxOutputTokens: 8192, ...(json && { responseMimeType: 'application/json' }) },
    });
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return {
    text: parts.filter((p) => !p.thought).map((p) => p.text || '').join(''),
    usage: { input: data?.usageMetadata?.promptTokenCount, output: data?.usageMetadata?.candidatesTokenCount },
  };
}

async function callOllama({ system, messages, json }) {
  const data = await post('Ollama (local)', `${env('OLLAMA_URL', 'http://localhost:11434')}/api/chat`, {}, {
    model: PROVIDERS.ollama.model(),
    messages: [{ role: 'system', content: system }, ...messages],
    stream: false,
    options: { temperature: 0.3 },
    ...(json && { format: 'json' }),
  });
  return { text: data?.message?.content ?? '', usage: { input: data?.prompt_eval_count, output: data?.eval_count } };
}

/** Calls the configured provider, then the fallback provider if the first one fails. */
export async function complete(request) {
  const status = aiStatus();
  if (!status.configured) throw new HttpError(503, `AI assistant is not set up: ${status.reason}. See "AI assistant setup" in README.md.`);
  const chain = [status.provider, status.fallback?.provider].filter(Boolean);
  let lastError;
  for (const name of chain) {
    try {
      const result = await PROVIDERS[name].call(request);
      if (!result.text.trim()) throw new HttpError(502, `${PROVIDERS[name].label} returned an empty answer. Try again.`);
      return { ...result, provider: name, model: PROVIDERS[name].model() };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
