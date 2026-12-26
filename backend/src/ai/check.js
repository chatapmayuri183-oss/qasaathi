// Diagnoses the AI setup: run "npm run ai:check" from the project folder.
// Shows the provider and model, lists the models your key can use, and sends one tiny test request.
// Your API key is never printed.
import 'dotenv/config';
import { aiStatus, complete } from './providers.js';

const env = (key, fallback = '') => process.env[key]?.trim() || fallback;
const status = aiStatus();
console.log(`Provider: ${status.provider || '(none)'}   Model: ${status.model || '(none)'}`);
if (!status.configured) {
  console.log(`Not configured: ${status.reason}`);
  process.exit(1);
}

async function listModels() {
  try {
    if (status.provider === 'groq') {
      const res = await fetch(`${env('GROQ_BASE_URL', 'https://api.groq.com/openai/v1')}/models`, {
        headers: { authorization: `Bearer ${env('GROQ_API_KEY')}` },
      });
      const data = await res.json();
      return res.ok ? data.data.filter((m) => m.active !== false).map((m) => m.id) : null;
    }
    if (status.provider === 'gemini') {
      const res = await fetch(`${env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta')}/models?pageSize=200`, {
        headers: { 'x-goog-api-key': env('GEMINI_API_KEY') },
      });
      const data = await res.json();
      return res.ok ? data.models.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace('models/', '')) : null;
    }
    const res = await fetch(`${env('OLLAMA_URL', 'http://localhost:11434')}/api/tags`);
    return res.ok ? (await res.json()).models.map((m) => m.name) : null;
  } catch {
    return null;
  }
}

const models = await listModels();
if (models) {
  const skip = /whisper|tts|guard|embed|orpheus|image|audio|live|aqa|veo|imagen/i;
  console.log(`\nChat models your key can use:\n  ${models.filter((m) => !skip.test(m)).sort().join('\n  ')}`);
  console.log(models.includes(status.model) ? `\n✓ "${status.model}" is available.` : `\n✗ "${status.model}" is NOT in the list. Pick one above and set it in backend/.env.`);
}

try {
  const result = await complete({ system: 'You are a test.', messages: [{ role: 'user', content: 'Reply with the single word OK.' }] });
  console.log(`\n✓ Test request worked (${result.provider} · ${result.model}): ${result.text.trim().slice(0, 60)}`);
} catch (error) {
  console.log(`\n✗ Test request failed: ${error.message}`);
  process.exitCode = 1;
}
