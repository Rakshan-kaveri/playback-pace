/* Playback Pace — background service worker.
 * Only job: fetch YouTube sponsor/promo segments from the community SponsorBlock database
 * (https://sponsor.ajay.app, data licensed CC BY-NC-SA 4.0).
 *
 * Privacy: we never send the video ID. We send the first 4 hex characters of its SHA-256 hash, get
 * back segments for every video sharing that prefix, and keep only the one whose full ID matches. */
'use strict';

const API = 'https://sponsor.ajay.app/api/skipSegments/';
const TTL_MS = 10 * 60 * 1000;
const cache = new Map(); // key -> {at, segments}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function getSegments(videoId, categories) {
  if (!/^[\w-]{11}$/.test(videoId)) return [];
  const cats = [...new Set(categories)].filter((c) => /^[a-z_]+$/.test(c)).sort();
  if (!cats.length) return [];
  const key = `${videoId}|${cats.join(',')}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.segments;

  const prefix = (await sha256Hex(videoId)).slice(0, 4);
  const url = `${API}${prefix}?categories=${encodeURIComponent(JSON.stringify(cats))}&actionTypes=${encodeURIComponent('["skip"]')}`;
  const res = await fetch(url, { credentials: 'omit', cache: 'no-store' });
  let segments = [];
  if (res.status !== 404) {
    if (!res.ok) throw new Error(`SponsorBlock HTTP ${res.status}`);
    const data = await res.json();
    const entry = Array.isArray(data) ? data.find((d) => d.videoID === videoId) : null;
    segments = (entry?.segments || [])
      .filter((s) => Array.isArray(s.segment) && s.segment[1] > s.segment[0])
      .map((s) => ({
        start: Number(s.segment[0]),
        end: Number(s.segment[1]),
        category: String(s.category),
        uuid: String(s.UUID),
        videoDuration: Number(s.videoDuration) || 0,
      }))
      .sort((a, b) => a.start - b.start);
  }
  cache.set(key, { at: Date.now(), segments });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return segments;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'pp:sb-segments') return false;
  getSegments(String(msg.videoId || ''), Array.isArray(msg.categories) ? msg.categories : [])
    .then((segments) => sendResponse({ ok: true, segments }))
    .catch((e) => sendResponse({ ok: false, segments: [], error: String(e?.message || e) }));
  return true; // async response
});
