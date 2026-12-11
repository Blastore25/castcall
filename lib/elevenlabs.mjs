// The ElevenLabs calls CastCall can make, with YOUR key (ELEVENLABS_API_KEY in .env). Transcribing and converting cost
// credits on your account; listing your voices is free.
import { readFileSync } from 'node:fs';
import { env, need, stop } from './local.mjs';

const API = (process.env.ELEVENLABS_URL || 'https://api.elevenlabs.io/v1').replace(/\/*$/, '/');      // tests point this at a stand-in
async function call(path, form) {
  const key = need(env(), 'ELEVENLABS_API_KEY').ELEVENLABS_API_KEY;
  const r = await fetch(API + path, { method: form ? 'POST' : 'GET', headers: { 'xi-api-key': key }, body: form });
  if (!r.ok) stop(`ElevenLabs answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r;
}
const wav = f => new Blob([readFileSync(f)], { type: 'audio/wav' });

/** The words heard in a WAV file. */
export async function transcribe(file) {
  const form = new FormData(); form.set('model_id', 'scribe_v1'); form.set('file', wav(file), 'line.wav');
  return (await (await call('speech-to-text', form)).json()).text || '';
}
/** The same performance in another voice (MP3 bytes). voiceId is a voice in your ElevenLabs account. */
export async function convert(file, voiceId, { clean = false } = {}) {      // clean: ElevenLabs removes background noise from the take before changing the voice
  if (!/^[A-Za-z0-9]{10,40}$/.test(voiceId)) stop('That does not look like an ElevenLabs voice id.');
  const form = new FormData(); form.set('model_id', 'eleven_multilingual_sts_v2'); if (clean) form.set('remove_background_noise', 'true'); form.set('audio', wav(file), 'line.wav');
  return Buffer.from(await (await call('speech-to-speech/' + voiceId, form)).arrayBuffer());
}
/** The voices in your ElevenLabs account: [{voice_id, name, category, labels, description}]. */
export async function voices() { return (await (await call('voices')).json()).voices || []; }
