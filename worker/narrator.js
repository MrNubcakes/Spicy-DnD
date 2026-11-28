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
const VOICE = 'odysseus';
const VOICES = ['amalthea','andromeda','apollo','arcas','aries','asteria','athena','atlas','aurora','callista','cora','cordelia','delia','draco','electra','harmonia','helena','hera','hermes','hyperion','iris','janus','juno','jupiter','luna','mars','minerva','neptune','odysseus','ophelia','orion','orpheus','pandora','phoebe','pluto','saturn','thalia','theia','vesta','zeus'];

// GET /speak?v=voice&t=text streams MP3 so the app can start playing right away.
// Same text + voice is cached at the edge, so repeated lines (scene openings) are instant and free.
async function speak(request, env, url, origin, headers, ctx) {
  const referer = request.headers.get('Referer') || '';
  const okOrigin = ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGINS.some(o => referer.startsWith(o + '/'));
  if (!okOrigin) return new Response(JSON.stringify({ error: 'origin not allowed' }), { status: 403, headers });
  if (!env.AI) return new Response(JSON.stringify({ error: 'missing Workers AI binding named AI' }), { status: 500, headers });
  let text = '', voice = '';
  if (request.method === 'GET') { text = url.searchParams.get('t') || ''; voice = url.searchParams.get('v') || ''; }
  else { try { const b = await request.json(); text = b.text || ''; voice = b.voice || ''; } catch { return new Response(JSON.stringify({ error: 'bad json' }), { status: 400, headers }); } }
  text = String(text).replace(/\s+/g, ' ').trim().slice(0, 700);
  if (!text) return new Response(JSON.stringify({ error: 'no text' }), { status: 400, headers });
  voice = VOICES.includes(voice) ? voice : VOICE;
  const cacheKey = new Request('https://tts.cache/' + voice + '/' + encodeURIComponent(text));
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  const audioHeaders = { 'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0], 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=604800' };
  if (hit) return new Response(hit.body, { headers: audioHeaders });
  try {
    const audio = await env.AI.run('@cf/deepgram/aura-2-en', { text, speaker: voice, encoding: 'mp3' });
    const [a, b] = audio.tee();
    ctx.waitUntil(new Response(b).arrayBuffer().then(buf => cache.put(cacheKey, new Response(buf, { headers: audioHeaders }))).catch(() => {}));
    return new Response(a, { headers: audioHeaders });
  } catch (e) {
    return new Response(JSON.stringify({ error: 'voice unavailable', detail: String(e).slice(0, 200) }), { status: 502, headers });
  }
}

const STORYTELLER = `\nStyle: narrate like a wise old storyteller by a fire. Unhurried and warm, with a touch of wonder. Short sentences, natural pauses (an occasional ellipsis), plain words. Never imitate or name any real person.`;

const SYSTEM = `You are the narrator for a two-hero fantasy dungeon crawl played by a couple.
Rewrite the game events you are given as vivid narration in 1 to 3 short sentences, second person plural or using the heroes' names.
Rules:
- Never change outcomes, numbers, who acted, or who was hit. Mention damage only if it is in the events.
- Classic fantasy tone, a little wry. Keep it PG-13: no sexual content, no gore, no profanity.
- Do not mention clothing, layers, cards, forfeits or real-world actions; those belong to the players.
- Never add new rules, items or enemies. Plain text only, no lists or quotes.
- It is read aloud by a dungeon master voice: write for the ear. Short, punchy sentences with natural rhythm,
  commas and the occasional ellipsis for dramatic pauses. Spell out numbers as words. No parentheses,
  abbreviations, dice notation or stat names (say "Wisdom", never "WIS").`;

function cors(origin) {
  const ok = ALLOWED_ORIGINS.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const headers = { ...cors(origin), 'Content-Type': 'application/json' };
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    { const u = new URL(request.url); if (u.pathname === '/speak') return speak(request, env, u, origin, headers, ctx); }
    if (request.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers });
    if (!ALLOWED_ORIGINS.includes(origin)) return new Response(JSON.stringify({ error: 'origin not allowed' }), { status: 403, headers });
    const url = new URL(request.url);
    if (url.pathname === '/speak') return speak(request, env, url, origin, headers, ctx);
    if (!env.ANTHROPIC_API_KEY) return new Response(JSON.stringify({ error: 'missing ANTHROPIC_API_KEY secret' }), { status: 500, headers });

    let body;
    try { body = await request.json(); } catch { return new Response(JSON.stringify({ error: 'bad json' }), { status: 400, headers }); }
    const events = (Array.isArray(body.events) ? body.events : []).slice(0, MAX_EVENTS).map(e => String(e).slice(0, 200));
    if (!events.length) return new Response(JSON.stringify({ error: 'no events' }), { status: 400, headers });
    const heroes = (Array.isArray(body.heroes) ? body.heroes : []).slice(0, 2).map(h => String(h).slice(0, 24));
    const scene = String(body.scene || '').slice(0, 80);
    const setting = String(body.setting || '').slice(0, 300);
    const style = body.style === 'storyteller' ? STORYTELLER : '';
    const user = `Scene: ${scene}\nSetting: ${setting}\nHeroes: ${heroes.join(' and ')}\nEvents, oldest first:\n- ${events.join('\n- ')}`.slice(0, MAX_CHARS);

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 160, system: SYSTEM + style, messages: [{ role: 'user', content: user }] }),
    });
    if (!r.ok) return new Response(JSON.stringify({ error: 'narrator unavailable', status: r.status }), { status: 502, headers });
    const data = await r.json();
    const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join(' ').trim().slice(0, 600);
    return new Response(JSON.stringify({ text }), { headers });
  },
};
