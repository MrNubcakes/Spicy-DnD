// Strip Dungeon narrator: Cloudflare Worker that turns game events into short narration.
// Deploy: Cloudflare dashboard > Workers & Pages > Create > Worker > paste this file > Deploy.
// Then Settings > Variables and Secrets > add Secret ANTHROPIC_API_KEY,
// and Settings > Bindings > Add > Workers AI, variable name AI (for the spoken narrator).
// The key never reaches the app or the repo.

const ALLOWED_ORIGINS = ['https://mrnubcakes.github.io'];
const MODEL = 'claude-haiku-5-5';
const MAX_EVENTS = 8;
const MAX_CHARS = 1200;
// Narrator voice (Deepgram Aura-2 on Workers AI). Needs a Workers AI binding named AI.
const VOICE = 'helena';
const VOICES = ['helena', 'delia', 'thalia', 'luna', 'andromeda', 'aurora', 'harmonia', 'iris'];

const SYSTEM = `You are the narrator for a two-hero fantasy dungeon crawl played by a couple.
Rewrite the game events you are given as vivid narration in 1 to 3 short sentences, second person plural or using the heroes' names.
Rules:
- Never change outcomes, numbers, who acted, or who was hit. Mention damage only if it is in the events.
- Classic fantasy tone, a little wry. Keep it PG-13: no sexual content, no gore, no profanity.
- Do not mention clothing, layers, cards, forfeits or real-world actions; those belong to the players.
- Never add new rules, items or enemies. Plain text only, no lists or quotes.`;

function cors(origin) {
  const ok = ALLOWED_ORIGINS.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = { ...cors(origin), 'Content-Type': 'application/json' };
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    if (request.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers });
    if (!ALLOWED_ORIGINS.includes(origin)) return new Response(JSON.stringify({ error: 'origin not allowed' }), { status: 403, headers });
    const path = new URL(request.url).pathname;
    if (path === '/speak') {
      if (!env.AI) return new Response(JSON.stringify({ error: 'missing Workers AI binding named AI' }), { status: 500, headers });
      let b; try { b = await request.json(); } catch { return new Response(JSON.stringify({ error: 'bad json' }), { status: 400, headers }); }
      const text = String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 700);
      if (!text) return new Response(JSON.stringify({ error: 'no text' }), { status: 400, headers });
      const voice = VOICES.includes(b.voice) ? b.voice : VOICE;
      try {
        const audio = await env.AI.run('@cf/deepgram/aura-2-en', { text, speaker: voice, encoding: 'mp3' });
        return new Response(audio, { headers: { ...cors(origin), 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
      } catch (e) {
        return new Response(JSON.stringify({ error: 'voice unavailable', detail: String(e).slice(0, 200) }), { status: 502, headers });
      }
    }
    if (!env.ANTHROPIC_API_KEY) return new Response(JSON.stringify({ error: 'missing ANTHROPIC_API_KEY secret' }), { status: 500, headers });

    let body;
    try { body = await request.json(); } catch { return new Response(JSON.stringify({ error: 'bad json' }), { status: 400, headers }); }
    const events = (Array.isArray(body.events) ? body.events : []).slice(0, MAX_EVENTS).map(e => String(e).slice(0, 200));
    if (!events.length) return new Response(JSON.stringify({ error: 'no events' }), { status: 400, headers });
    const heroes = (Array.isArray(body.heroes) ? body.heroes : []).slice(0, 2).map(h => String(h).slice(0, 24));
    const scene = String(body.scene || '').slice(0, 80);
    const setting = String(body.setting || '').slice(0, 300);
    const user = `Scene: ${scene}\nSetting: ${setting}\nHeroes: ${heroes.join(' and ')}\nEvents, oldest first:\n- ${events.join('\n- ')}`.slice(0, MAX_CHARS);

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 160, system: SYSTEM, messages: [{ role: 'user', content: user }] }),
    });
    if (!r.ok) return new Response(JSON.stringify({ error: 'narrator unavailable', status: r.status }), { status: 502, headers });
    const data = await r.json();
    const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join(' ').trim().slice(0, 600);
    return new Response(JSON.stringify({ text }), { headers });
  },
};
