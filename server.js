import http from "node:http";

const PORT = process.env.PORT || 4000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAX_METADATA_IDS_PER_REQUEST = 12;
const METADATA_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24시간 (발매일·장르는 거의 변하지 않음)
const METADATA_CACHE_MAX_SIZE = 1000;
const METADATA_CONCURRENCY = 3;
const METADATA_BATCH_DELAY_MS = 120;

function cleanText(text) {
  return String(text || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractSongId(trackId) {
  const match = String(trackId || "").match(/^(?:melon-)?(\d+)$/);
  return match ? match[1] : null;
}

/**
 * 멜론 곡 상세 HTML에서 발매일(YYYY.MM.DD), 발매 연도(YYYY), 장르를 파싱합니다.
 */
export function parseMelonSongMetadata(html) {
  const source = String(html || "");

  const releaseDateMatch = source.match(
    /<dt[^>]*>\s*발매일\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );
  const genreMatch = source.match(
    /<dt[^>]*>\s*장르\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );

  const releaseDate = releaseDateMatch ? cleanText(releaseDateMatch[1]) : "";
  const yearMatch = releaseDate.match(/\b(19|20)\d{2}\b/);
  const releaseYear = yearMatch ? Number(yearMatch[0]) : null;
  const genre = genreMatch ? cleanText(genreMatch[1]) : "";

  return {
    releaseDate,
    releaseYear,
    genre,
  };
}

/**
 * [Proxy Pattern - Server-Side Caching Proxy]
 * MelonMetadataCachingProxy
 *
 * 멜론 곡 상세 페이지(song/detail.htm) 요청을 캐싱하고,
 * 동시 요청 수 제한(Concurrency Limit)과 동일 곡 중복 요청 병합(In-flight Dedup)을 수행해
 * 멜론 서버 트래픽 부담과 IP 차단 위험을 최소화합니다.
 */
class MelonMetadataCachingProxy {
  constructor({
    ttlMs = METADATA_CACHE_TTL_MS,
    maxSize = METADATA_CACHE_MAX_SIZE,
    concurrency = METADATA_CONCURRENCY,
    batchDelayMs = METADATA_BATCH_DELAY_MS,
  } = {}) {
    this._ttlMs = ttlMs;
    this._maxSize = maxSize;
    this._concurrency = concurrency;
    this._batchDelayMs = batchDelayMs;
    this._cache = new Map();
    this._inFlight = new Map();
  }

  _getValidCached(songId) {
    const entry = this._cache.get(songId);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this._cache.delete(songId);
      return null;
    }

    // LRU 갱신
    this._cache.delete(songId);
    this._cache.set(songId, entry);
    return entry.value;
  }

  _setCache(songId, value) {
    if (this._cache.size >= this._maxSize) {
      const oldestKey = this._cache.keys().next().value;
      if (oldestKey !== undefined) {
        this._cache.delete(oldestKey);
      }
    }
    this._cache.set(songId, {
      value,
      expiresAt: Date.now() + this._ttlMs,
    });
  }

  async _fetchSingleFromMelon(songId) {
    const url = `https://www.melon.com/song/detail.htm?songId=${encodeURIComponent(songId)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": USER_AGENT,
          Referer: "https://www.melon.com/",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8",
        },
      });

      if (!res.ok) {
        throw new Error(`Melon 상세 요청 실패 (${res.status})`);
      }

      const html = await res.text();
      return parseMelonSongMetadata(html);
    } finally {
      clearTimeout(timer);
    }
  }

  async getMetadataForSongId(songId) {
    const cached = this._getValidCached(songId);
    if (cached) {
      return cached;
    }

    if (this._inFlight.has(songId)) {
      return this._inFlight.get(songId);
    }

    const promise = this._fetchSingleFromMelon(songId)
      .then((metadata) => {
        // 유의미한 메타데이터를 얻었을 때만 장시간 캐시 (일시 오류 시 재시도 허용)
        if (metadata.releaseYear !== null || metadata.genre) {
          this._setCache(songId, metadata);
        }
        return metadata;
      })
      .catch((err) => {
        console.warn(`[metadata:melon warn] songId=${songId}:`, err.message);
        return { releaseDate: "", releaseYear: null, genre: "" };
      })
      .finally(() => {
        this._inFlight.delete(songId);
      });

    this._inFlight.set(songId, promise);
    return promise;
  }

  async getMetadataBatch(trackIds = []) {
    const results = {};
    const uncachedPairs = [];

    for (const rawId of trackIds) {
      const songId = extractSongId(rawId);
      if (!songId) continue;

      const normalizedKey = `melon-${songId}`;
      const cached = this._getValidCached(songId);
      if (cached) {
        results[normalizedKey] = cached;
      } else {
        uncachedPairs.push({ key: normalizedKey, songId });
      }
    }

    // 동시성 제한(최대 3건씩 배치 실행)으로 멜론 서버 부하 및 차단 위험 완화
    for (let i = 0; i < uncachedPairs.length; i += this._concurrency) {
      const batch = uncachedPairs.slice(i, i + this._concurrency);
      const batchResults = await Promise.all(
        batch.map(async ({ key, songId }) => {
          const metadata = await this.getMetadataForSongId(songId);
          return [key, metadata];
        })
      );

      for (const [key, metadata] of batchResults) {
        results[key] = metadata;
      }

      if (i + this._concurrency < uncachedPairs.length && this._batchDelayMs > 0) {
        await sleep(this._batchDelayMs);
      }
    }

    return results;
  }
}

const melonMetadataProxy = new MelonMetadataCachingProxy();

/**
 * 멜론(Melon) 단일 기준 음원 검색
 * 모든 트랙의 고유 식별자를 `melon-${SONGID}`로 고정합니다.
 */
async function searchMelon(query) {
  const url = `https://www.melon.com/search/keyword/index.json?query=${encodeURIComponent(query)}`;

  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Referer: "https://www.melon.com/",
      Accept: "application/json, text/javascript, */*; q=0.01",
    },
  });

  if (!res.ok) {
    throw new Error(`Melon 요청 실패 (${res.status})`);
  }

  const rawText = (await res.text()).trim();
  const jsonText = rawText.startsWith("{")
    ? rawText
    : rawText.replace(/^[^(]+\(/, "").replace(/\);?$/, "");
  const data = JSON.parse(jsonText);
  const songs = data?.SONGCONTENTS || [];

  return songs
    .filter((item) => item && item.SONGID)
    .slice(0, 12)
    .map((item) => {
      const rawImg = item.ALBUMIMG || "";
      const artworkUrl = rawImg
        ? rawImg.replace(/\/melon\/resize\/\d+/, "/melon/resize/500")
        : "/img/featured_item_1.jpg";

      return {
        id: `melon-${item.SONGID}`,
        trackName: cleanText(item.SONGNAME),
        artistName: cleanText(item.ARTISTNAME),
        albumName: cleanText(item.ALBUMNAME),
        artworkUrl,
        musicUrl: `https://www.melon.com/song/detail.htm?songId=${item.SONGID}`,
      };
    });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === "GET" && url.pathname === "/api/search") {
    const q = (url.searchParams.get("q") || "").trim();
    if (!q) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "검색어를 입력해주세요." }));
      return;
    }

    try {
      const tracks = await searchMelon(q);
      console.log(`[search:melon] "${q}" -> ${tracks.length}건`);

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ results: tracks }));
    } catch (err) {
      console.error("[search:melon error]", err);
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          error: "멜론 음원 검색 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
        })
      );
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/tracks/metadata") {
    const idsParam = (url.searchParams.get("ids") || "").trim();
    if (!idsParam) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "조회할 음원 ID 목록(ids)을 입력해주세요." }));
      return;
    }

    const uniqueIds = Array.from(
      new Set(
        idsParam
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean)
      )
    ).slice(0, MAX_METADATA_IDS_PER_REQUEST);

    if (uniqueIds.length === 0) {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ metadata: {} }));
      return;
    }

    try {
      const metadata = await melonMetadataProxy.getMetadataBatch(uniqueIds);
      console.log(`[metadata:melon] ${uniqueIds.length}건 조회 완료`);

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ metadata }));
    } catch (err) {
      console.error("[metadata:melon error]", err);
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          error: "음원 상세 메타데이터 조회 중 오류가 발생했습니다.",
        })
      );
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "Not Found" }));
});

if (process.argv[1] && process.argv[1].endsWith("server.js")) {
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`Music proxy server running on http://127.0.0.1:${PORT}`);
  });
}