import { randomUUID } from 'node:crypto';
import { MAX_IMAGE_BYTES } from './image-policy.mjs';

export const DEFAULT_WEB_MEDIA_WAIT_MS = 30000;
export const MAX_WEB_MEDIA_WAIT_MS = 120000;
export function webMediaWaitMs(value = DEFAULT_WEB_MEDIA_WAIT_MS) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_WEB_MEDIA_WAIT_MS) throw new Error('WEB_MEDIA_WAIT_INVALID');
  return value;
}

// Only fixed DOM/media operations execute in the page; arguments never contain code.
export function describeWebMedia(element) {
  const ranges = source => Array.from({ length: source.length }, (_, i) => ({ start: source.start(i), end: source.end(i) }));
  return { kind: element.tagName.toLowerCase(), duration: Number.isFinite(element.duration) ? element.duration : null,
    live: element.duration === Infinity, current_time: element.currentTime, paused: element.paused,
    ready_state: element.readyState, error: element.error ? 'WEB_MEDIA_PLAYBACK_ERROR' : null,
    encrypted: !!element.mediaKeys, seekable: ranges(element.seekable), buffered: ranges(element.buffered),
    width: element.videoWidth ?? null, height: element.videoHeight ?? null,
    tracks: Array.from(element.textTracks ?? [], (track, index) => ({ index, kind: track.kind,
      language: track.language.slice(0, 80), label: track.label.slice(0, 200), mode: track.mode })) };
}

// Wait for the current frame without starting playback or changing its time.
export function waitWebMediaFrame(element, waitMs = 30000) {
  return new Promise((accept, reject) => {
    if (element.mediaKeys) return reject(new Error('WEB_MEDIA_ENCRYPTED'));
    if (element.error) return reject(new Error('WEB_MEDIA_PLAYBACK_ERROR'));
    if (element.readyState >= 2) return accept(element.currentTime);
    const events = ['loadeddata', 'canplay', 'timeupdate', 'error', 'encrypted'];
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      for (const event of events) element.removeEventListener(event, check);
      error ? reject(new Error(error)) : accept(element.currentTime);
    };
    const check = () => {
      if (element.mediaKeys) finish('WEB_MEDIA_ENCRYPTED');
      else if (element.error) finish('WEB_MEDIA_PLAYBACK_ERROR');
      else if (element.readyState >= 2) finish();
    };
    const timer = setTimeout(() => finish('WEB_MEDIA_FRAME_NOT_READY'), waitMs);
    for (const event of events) element.addEventListener(event, check);
    check();
  });
}

export function seekWebMedia(element, { seconds, wait_ms = 30000 }) {
  return new Promise((accept, reject) => {
    if (element.mediaKeys) return reject(new Error('WEB_MEDIA_ENCRYPTED'));
    if (element.error) return reject(new Error('WEB_MEDIA_PLAYBACK_ERROR'));
    const inside = Array.from({ length: element.seekable.length }, (_, i) =>
      seconds >= element.seekable.start(i) && seconds < element.seekable.end(i)).some(Boolean);
    if (!inside) return reject(new Error('WEB_MEDIA_OUTSIDE_SEEKABLE_RANGE'));
    const video = element.tagName.toLowerCase() === 'video';
    if (video && typeof element.requestVideoFrameCallback !== 'function') return reject(new Error('WEB_MEDIA_FRAME_CALLBACK_UNSUPPORTED'));
    let callback, timer;
    const finish = (error, time) => {
      clearTimeout(timer); element.removeEventListener('seeked', seeked); element.removeEventListener('error', failed);
      if (callback !== undefined) element.cancelVideoFrameCallback(callback);
      element.pause();
      error ? reject(new Error(error)) : accept(time);
    };
    const failed = () => finish('WEB_MEDIA_PLAYBACK_ERROR');
    const presented = () => {
      if (!video) return finish(null, element.currentTime);
      callback = element.requestVideoFrameCallback((_, frame) => finish(
        Math.abs(frame.mediaTime - seconds) > 0.3 ? 'WEB_MEDIA_TIMESTAMP_MISMATCH' : null, frame.mediaTime));
      // Some players need playback to present a decoded frame after seeking.
      element.muted = true; element.play().catch(() => {});
    };
    const seeked = () => presented();
    timer = setTimeout(() => finish('WEB_MEDIA_SEEK_TIMEOUT'), wait_ms);
    element.addEventListener('error', failed, { once: true });
    try {
      if (Math.abs(element.currentTime - seconds) < 0.01 && element.readyState >= 2) presented();
      else { element.addEventListener('seeked', seeked, { once: true }); element.currentTime = seconds; }
    } catch { finish('WEB_MEDIA_SEEK_FAILED'); }
  });
}

export function readWebTextTrack(element, { track_index, start, end }) {
  const track = element.textTracks?.[track_index];
  if (!track) throw new Error('WEB_MEDIA_TRACK_NOT_FOUND');
  if (track.mode === 'disabled') track.mode = 'hidden';
  const cues = []; let characters = 0; let truncated = false;
  for (const cue of Array.from(track.cues ?? [])) {
    if (cue.endTime <= start || cue.startTime >= end) continue;
    const text = String(cue.text ?? '').slice(0, 3000);
    if (cues.length >= 100 || characters + text.length > 12000) { truncated = true; break; }
    cues.push({ start: cue.startTime, end: cue.endTime, text }); characters += text.length;
  }
  return { status: track.cues === null ? 'NOT_LOADED' : cues.length ? 'AVAILABLE' : 'NO_CUES_IN_WINDOW',
    language: track.language.slice(0, 80), cues, truncated };
}

// Decode only codes emitted by our fixed page functions, never arbitrary page text.
const pageErrorCodes = new Set([
  'WEB_MEDIA_ENCRYPTED', 'WEB_MEDIA_PLAYBACK_ERROR', 'WEB_MEDIA_OUTSIDE_SEEKABLE_RANGE',
  'WEB_MEDIA_FRAME_CALLBACK_UNSUPPORTED', 'WEB_MEDIA_TIMESTAMP_MISMATCH',
  'WEB_MEDIA_SEEK_TIMEOUT', 'WEB_MEDIA_SEEK_FAILED', 'WEB_MEDIA_TRACK_NOT_FOUND', 'WEB_MEDIA_FRAME_NOT_READY',
]);
async function evaluateMedia(handle, operation, argument) {
  try { return await handle.evaluate(operation, argument); }
  catch (error) {
    const firstLine = String(error.message ?? '').split('\n', 1)[0];
    const code = firstLine.replace(/^elementHandle\.evaluate: (?:Error: )?/, '');
    throw new Error(pageErrorCodes.has(code) ? code
      : error.name === 'TimeoutError' ? 'WEB_MEDIA_EVALUATION_TIMEOUT' : 'WEB_MEDIA_EVALUATION_FAILED');
  }
}

// References cover actual video/audio elements, including checked child frames.
// Document replacement and explicit rediscovery dispose references rather than
// guessing replacements. Unrelated frames/history changes leave live players alone.
function mediaIdentity(node) {
  const connected = node.isConnected && node.ownerDocument === document;
  return { connected, source: connected ? node.currentSrc || node.src || '' : '' };
}

export class WebPlayers {
  constructor(page) {
    this.page = page; this.handles = new Map(); this.sources = new Map(); this.owners = new Map(); this.generation = 0; this.pending = new Set();
    this.navigation = () => { void this.clear(); };
    page.on('domcontentloaded', this.navigation);
  }
  async clear() {
    this.generation++;
    const handles = [...this.handles.values()]; this.handles.clear(); this.sources.clear(); this.owners.clear();
    const task = Promise.allSettled(handles.map(handle => handle.dispose()));
    this.pending.add(task);
    try { await task; } finally { this.pending.delete(task); }
  }
  async list() {
    await this.clear(); const generation = this.generation; const media = []; const acquired = new Set();
    try {
      for (const frame of this.page.frames()) {
        let handles;
        try { handles = await frame.$$('video,audio'); }
        catch (error) { if (frame.isDetached?.()) continue; throw error; }
        for (const handle of handles) acquired.add(handle);
        for (const handle of handles) {
          if (generation !== this.generation) throw new Error('WEB_MEDIA_STALE');
          let identity, description;
          try {
            identity = await frame.evaluate(mediaIdentity, handle);
            if (!identity.connected || frame.isDetached?.()) continue;
            description = await evaluateMedia(handle, describeWebMedia);
          }
          catch (error) { if (frame.isDetached?.()) continue; throw error; }
          if (!identity.connected || frame.isDetached?.()) continue;
          const media_id = randomUUID(); this.handles.set(media_id, handle); this.sources.set(media_id, identity.source);
          this.owners.set(media_id, frame);
          media.push({ media_id, ...description });
        }
      }
      if (generation !== this.generation) throw new Error('WEB_MEDIA_STALE');
      return { media, untrusted: true, limitation: 'Only HTML video/audio players are discoverable. Canvas-only, DRM and unsupported codecs may be unavailable. IDs expire on document/player/source replacement, rediscovery or page closure. History/hash updates and unrelated frame navigation do not invalidate a still-connected player.' };
    } catch (error) { await this.clear(); throw error; }
    finally {
      const retained = new Set(this.handles.values());
      await Promise.allSettled([...acquired].filter(handle => !retained.has(handle)).map(handle => handle.dispose()));
    }
  }
  async resolve(id) {
    const handle = this.handles.get(id);
    const owner = this.owners.get(id);
    const identity = handle && owner && await owner.evaluate(mediaIdentity, handle).catch(() => null);
    if (!handle || !identity?.connected || identity.source !== this.sources.get(id)
      || this.handles.get(id) !== handle) {
      if (this.handles.get(id) === handle) { this.handles.delete(id); this.sources.delete(id); this.owners.delete(id); }
      await handle?.dispose().catch(() => {});
      throw new Error('WEB_MEDIA_STALE');
    }
    return handle;
  }
  async read({ media_id, seconds, capture = true, wait_ms }) {
    const waitMs = webMediaWaitMs(wait_ms);
    const handle = await this.resolve(media_id);
    const initial = await evaluateMedia(handle, describeWebMedia);
    if (initial.encrypted) throw new Error('WEB_MEDIA_ENCRYPTED');
    if (capture && initial.kind !== 'video') throw new Error('WEB_MEDIA_VIDEO_REQUIRED');
    let actual, loading;
    try {
      actual = seconds !== undefined ? await evaluateMedia(handle, seekWebMedia, { seconds, wait_ms: waitMs })
        : capture ? await evaluateMedia(handle, waitWebMediaFrame, waitMs) : initial.current_time;
    } catch (error) {
      if (!['WEB_MEDIA_FRAME_NOT_READY', 'WEB_MEDIA_SEEK_TIMEOUT'].includes(error.message)) throw error;
      loading = error.message;
    }
    await this.resolve(media_id);
    const metadata = await evaluateMedia(handle, describeWebMedia);
    if (metadata.encrypted) throw new Error('WEB_MEDIA_ENCRYPTED');
    if (metadata.error) throw new Error('WEB_MEDIA_PLAYBACK_ERROR');
    if (loading || capture && metadata.ready_state < 2) return {
      media_id, ...metadata, status: 'loading', frame_available: false,
      code: loading ?? 'WEB_MEDIA_FRAME_NOT_READY', requested_seconds: seconds ?? null, untrusted: true,
      guidance: 'The player is still loading; no frame was captured or inspected. The page remains open in this turn. '
        + 'You may send_reply with an honest progress message, continue other work, inspect the player, or read again with wait_ms up to 120000. '
        + 'Slow loading alone does not mean the video is inaccessible and does not require ending the turn. '
        + 'Do not replay clicks/submissions or reload automatically; closing the turn releases the browser.',
    };
    if (!capture) return { media_id, ...metadata, seconds: actual, untrusted: true };
    if (metadata.kind !== 'video') throw new Error('WEB_MEDIA_VIDEO_REQUIRED');
    let image;
    try { image = await handle.screenshot({ type: 'jpeg', quality: 75, timeout: 10000 }); }
    catch (error) { throw new Error(error.name === 'TimeoutError' ? 'WEB_MEDIA_SCREENSHOT_TIMEOUT' : 'WEB_MEDIA_SCREENSHOT_FAILED'); }
    if (image.length > MAX_IMAGE_BYTES) throw new Error('WEB_SCREENSHOT_TOO_LARGE');
    await this.resolve(media_id);
    return { media_id, ...metadata, seconds: actual, image, capture: 'video_element', untrusted: true };
  }
  async subtitles({ media_id, track_index = 0, start = 0, end = 120 }) {
    if (!(end > start) || end - start > 120) throw new Error('WEB_MEDIA_SUBTITLE_RANGE_INVALID');
    const handle = await this.resolve(media_id);
    const result = await evaluateMedia(handle, readWebTextTrack, { track_index, start, end });
    await this.resolve(media_id);
    return { media_id, track_index, start, end, ...result, untrusted: true,
      limitation: 'Only browser-exposed text-track cues, not custom subtitle overlays, canvas text or complete site transcripts. NOT_LOADED can be checked after the page loads the selected track.' };
  }
  async close() { this.page.off('domcontentloaded', this.navigation); await this.clear(); await Promise.allSettled([...this.pending]); }
}
