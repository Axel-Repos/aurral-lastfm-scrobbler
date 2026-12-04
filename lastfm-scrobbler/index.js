import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const ENDPOINT = "https://ws.audioscrobbler.com/2.0/";
const RETRY_CODES = new Set([11, 16, 29]);
const MIN_DURATION_MS = 30000;
const MAX_QUEUE = 500;
const BATCH = 50;

const sign = (params, secret) => {
  const base = Object.keys(params)
    .filter((key) => key !== "format" && key !== "callback")
    .sort()
    .map((key) => key + params[key])
    .join("");
  return createHash("md5").update(base + secret, "utf8").digest("hex");
};

class LastfmError extends Error {
  constructor(code, message) {
    super(`Last.fm: ${message}`);
    this.code = code;
  }
}

async function call(settings, params) {
  const body = { ...params, api_key: settings.apiKey };
  body.api_sig = sign(body, settings.apiSecret);
  body.format = "json";
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "aurral-lastfm-scrobbler/1.0.0" },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    throw new LastfmError(16, `could not reach Last.fm (${error.message})`);
  }
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  if (json && json.error) throw new LastfmError(json.error, json.message || `error ${json.error}`);
  if (!response.ok) throw new LastfmError(response.status >= 500 ? 16 : 0, `answered ${response.status}`);
  return json || {};
}

const statePath = (dataFolder) => `${dataFolder}/state.json`;

async function readState(dataFolder) {
  if (!dataFolder) return { queue: [], recent: [], sessionKey: null };
  try {
    const state = JSON.parse(await readFile(statePath(dataFolder), "utf8"));
    return { queue: state.queue || [], recent: state.recent || [], sessionKey: state.sessionKey || null };
  } catch {
    return { queue: [], recent: [], sessionKey: null };
  }
}

async function writeState(dataFolder, state) {
  if (!dataFolder) return;
  await mkdir(dataFolder, { recursive: true });
  await writeFile(statePath(dataFolder), JSON.stringify(state));
}

async function getSession(settings, state) {
  if (settings.sessionKey) return settings.sessionKey;
  return state.sessionKey;
}

async function sendBatch(settings, sk, scrobbles) {
  const params = { method: "track.scrobble", sk };
  scrobbles.forEach((item, index) => {
    params[`artist[${index}]`] = item.artist;
    params[`track[${index}]`] = item.title;
    params[`timestamp[${index}]`] = String(item.timestamp);
    if (item.album) params[`album[${index}]`] = item.album;
    if (item.duration) params[`duration[${index}]`] = String(item.duration);
    if (item.mbid) params[`mbid[${index}]`] = item.mbid;
  });
  return call(settings, params);
}

async function flush(settings, dataFolder, state) {
  const sk = await getSession(settings, state);
  if (!sk || !state.queue.length) return { sent: 0 };
  let sent = 0;
  while (state.queue.length) {
    const chunk = state.queue.slice(0, BATCH);
    try {
      await sendBatch(settings, sk, chunk);
    } catch (error) {
      if (RETRY_CODES.has(error.code)) {
        await writeState(dataFolder, state);
        return { sent, retry: true };
      }
      if (error.code === 6 || error.code === 13) {
        state.queue = state.queue.slice(chunk.length);
        continue;
      }
      await writeState(dataFolder, state);
      throw error;
    }
    state.queue = state.queue.slice(chunk.length);
    sent += chunk.length;
  }
  await writeState(dataFolder, state);
  return { sent };
}

function requireSettings(settings) {
  if (!settings.apiKey || !settings.apiSecret || !settings.aurralUser) {
    throw new Error("Fill in the Aurral username, API key and shared secret first");
  }
}

export default {
  async test({ settings, dataFolder }) {
    requireSettings(settings);
    const state = await readState(dataFolder);
    let sk = await getSession(settings, state);
    let note = "";
    if (!sk) {
      if (!settings.lastfmUsername || !settings.lastfmPassword) {
        throw new Error("Add a session key, or a Last.fm username and password for one-time sign-in");
      }
      const json = await call(settings, {
        method: "auth.getMobileSession",
        username: settings.lastfmUsername,
        password: settings.lastfmPassword,
      });
      sk = json.session && json.session.key;
      if (!sk) throw new Error("Last.fm did not return a session");
      if (dataFolder) {
        state.sessionKey = sk;
        await writeState(dataFolder, state);
        note = " Session saved. You can clear the username and password fields.";
      } else {
        note = ` Session key: ${sk}. Paste it into the session key field, then clear the username and password.`;
      }
    }
    const info = await call(settings, { method: "user.getInfo", sk });
    const name = info.user && info.user.name;
    return { message: `Connected to Last.fm as ${name || "unknown"}. No scrobble was sent.${note}` };
  },
  events: {
    async "track.played"({ settings, dataFolder, user, track, playedAt }) {
      if (!settings.apiKey || !settings.apiSecret || !settings.aurralUser) return;
      if (!user || String(user.username || "").toLowerCase() !== String(settings.aurralUser).trim().toLowerCase()) return;
      if (!track || !track.artist || !track.title) return;
      if (track.durationMs && track.durationMs < MIN_DURATION_MS) return;
      const timestamp = Math.floor((playedAt || Date.now()) / 1000);
      const key = `${timestamp}|${track.artist}|${track.title}`;
      const state = await readState(dataFolder);
      if (state.recent.includes(key)) return;
      state.recent = [...state.recent.slice(-99), key];
      state.queue.push({
        artist: track.artist,
        title: track.title,
        album: track.album || "",
        timestamp,
        duration: track.durationMs ? Math.round(track.durationMs / 1000) : 0,
        mbid: track.trackMbid || "",
      });
      if (state.queue.length > MAX_QUEUE) state.queue = state.queue.slice(-MAX_QUEUE);
      await writeState(dataFolder, state);
      const result = await flush(settings, dataFolder, state);
      if (result.sent) console.log(`Scrobbled ${result.sent}`);
    },
  },
  async scheduled({ settings, dataFolder }) {
    if (!settings.apiKey || !settings.apiSecret) return;
    const state = await readState(dataFolder);
    if (!state.queue.length) return;
    const result = await flush(settings, dataFolder, state);
    console.log(`Retry sent ${result.sent}, ${state.queue.length} left`);
  },
};
