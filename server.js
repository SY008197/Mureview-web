import http from "node:http";

const PORT = process.env.PORT || 4000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const DEFAULT_ARTWORK_URL = "/img/featured_item_1.jpg";
const MAX_SEARCH_RESULTS = 30;
const MAX_METADATA_IDS_PER_REQUEST = 30;
const METADATA_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24시간 (발매일·장르는 거의 변하지 않음)
const METADATA_CACHE_MAX_SIZE = 1000;
const DETAIL_CACHE_MAX_SIZE = 500;
const METADATA_CONCURRENCY = 6;
const METADATA_BATCH_DELAY_MS = 60;

function decodeCodePointSafely(code) {
  if (
    !Number.isInteger(code) ||
    code < 0 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return "";
  }
  return String.fromCodePoint(code);
}

function decodeHtmlEntities(text) {
  return String(text || "")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, dec) => decodeCodePointSafely(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      decodeCodePointSafely(Number.parseInt(hex, 16))
    )
    .replace(/&amp;/gi, "&");
}

function cleanText(text) {
  return decodeHtmlEntities(String(text || "").replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

function cleanMultilineText(rawHtml) {
  const withoutComments = String(rawHtml || "").replace(/<!--[\s\S]*?-->/g, "");
  // HTML 소스 자체의 줄바꿈은 렌더링 줄바꿈이 아니므로 공백으로 정규화한 뒤 <br> 등만 줄바꿈으로 변환
  const normalizedSource = withoutComments.replace(/\r?\n/g, " ");
  const withLineBreaks = normalizedSource
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li)>/gi, "\n")
    .replace(/(?!^)(?<!\n)[ \t]*<(?:p|div|li)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "");

  return decodeHtmlEntities(withLineBreaks)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 여는 <div> 정규식과 매칭되는 블록의 내부 HTML을 중첩 <div> 깊이를 계산해 안전하게 추출합니다.
 * 단순 non-greedy 정규식(([\s\S]*?)<\/div>) 사용 시 내부 중첩 <div>에서 조기 절단되는 문제를 방지합니다.
 */
function extractDivInnerHtml(source, openTagRegex) {
  const match = openTagRegex.exec(source);
  if (!match) return null;

  const contentStart = match.index + match[0].length;
  const divTagRegex = /<\/?div\b[^>]*>/gi;
  divTagRegex.lastIndex = contentStart;

  let depth = 1;
  let tagMatch;
  while ((tagMatch = divTagRegex.exec(source)) !== null) {
    const rawTag = tagMatch[0];
    if (rawTag.startsWith("</")) {
      depth -= 1;
      if (depth === 0) {
        return source.slice(contentStart, tagMatch.index);
      }
    } else if (!rawTag.endsWith("/>")) {
      depth += 1;
    }
  }

  return null;
}

function makeAlbumCoverKey(artistName, albumName) {
  const artist = String(artistName || "").trim().toLowerCase();
  const album = String(albumName || "").trim().toLowerCase();
  return artist && album ? `${artist}::${album}` : "";
}

function extractSongId(trackId) {
  const match = String(trackId || "").match(/^(?:melon-)?(\d+)$/);
  return match ? match[1] : null;
}

function normalizeMelonImageUrl(rawUrl) {
  let url = String(rawUrl || "").replace(/&amp;/g, "&").trim();
  if (!url) return "";
  if (url.startsWith("//")) {
    url = `https:${url}`;
  } else if (url.startsWith("http://")) {
    url = url.replace(/^http:\/\//i, "https://");
  }
  return url.replace(/\/melon\/resize\/\d+/, "/melon/resize/500");
}

function isAlbumArtworkUrl(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes("cdnimg.melon.co.kr") &&
    lower.includes("/album/images/") &&
    !lower.includes("noimage") &&
    !lower.includes("default")
  );
}

/**
 * 멜론 곡 상세 HTML에서 발매일(YYYY.MM.DD), 발매 연도(YYYY), 장르, 실제 앨범 커버 URL을 파싱합니다.
 * 멜론 로고(og:image)나 헤더 썸네일 등 무관한 이미지를 잘못 가져오지 않도록
 * `/album/images/` 경로가 포함된 실제 앨범 커버만 추출합니다.
 */
export function parseMelonSongMetadata(html) {
  const source = String(html || "");

  const releaseDateMatch = source.match(
    /<dt[^>]*>\s*발매일\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );
  const genreMatch = source.match(
    /<dt[^>]*>\s*장르\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );

  // 1순위: 곡 상세 대표 앨범 커버 영역(image_typeAll) 내 /album/images/ URL
  const imageTypeAllMatch = source.match(
    /class=["'][^"']*image_typeAll[^"']*["'][^>]*>[\s\S]*?<img[^>]+src=["']([^"']*\/album\/images\/[^"']+)["']/i
  );

  // 2순위: HTML 내 cdnimg.melon.co.kr의 /album/images/ URL
  const cdnAlbumMatches =
    source.match(/(?:https?:)?\/\/cdnimg\.melon\.co\.kr\/[^"'\s<>)]*\/album\/images\/[^"'\s<>)]+/gi) || [];
  const validCdnAlbumUrl = cdnAlbumMatches
    .map(normalizeMelonImageUrl)
    .find(isAlbumArtworkUrl);

  // 3순위: og:image (실제 /album/images/ URL인 경우만 채택)
  const ogImageMatch =
    source.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    source.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const normalizedOg = ogImageMatch ? normalizeMelonImageUrl(ogImageMatch[1]) : "";

  const candidates = [
    imageTypeAllMatch ? normalizeMelonImageUrl(imageTypeAllMatch[1]) : "",
    validCdnAlbumUrl || "",
    isAlbumArtworkUrl(normalizedOg) ? normalizedOg : "",
  ];
  const artworkUrl = candidates.find(isAlbumArtworkUrl) || "";

  const releaseDate = releaseDateMatch ? cleanText(releaseDateMatch[1]) : "";
  const yearMatch = releaseDate.match(/\b(19|20)\d{2}\b/);
  const releaseYear = yearMatch ? Number(yearMatch[0]) : null;
  const genre = genreMatch ? cleanText(genreMatch[1]) : "";

  return {
    releaseDate,
    releaseYear,
    genre,
    artworkUrl,
  };
}

/**
 * 멜론 곡 상세 HTML에서 곡명, 아티스트, 앨범명/앨범ID, 발매일, 장르, FLAC, 가사, 참여진(작사/작곡/편곡)을 파싱합니다.
 */
export function parseMelonSongDetail(html) {
  const source = String(html || "");
  const baseMeta = parseMelonSongMetadata(source);

  // 곡명
  const songNameBlock =
    extractDivInnerHtml(
      source,
      /<div\b[^>]*class=["'][^"']*\bsong_name\b[^"']*["'][^>]*>/i
    ) ??
    source.match(
      /<div[^>]*class=["'][^"']*\bsong_name\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
    )?.[1] ??
    "";
  let songTitle = "";
  if (songNameBlock) {
    const cleanedBlock = songNameBlock
      .replace(/<strong[^>]*class=["'][^"']*\bnone\b[^"']*["'][^>]*>[\s\S]*?<\/strong>/gi, "")
      .replace(/<span[^>]*class=["'][^"']*\bbullet_icons\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, "");
    songTitle = cleanText(cleanedBlock);
  }

  // 아티스트
  const artistBlock =
    extractDivInnerHtml(
      source,
      /<div\b[^>]*class=["'][^"']*\bartist\b[^"']*["'][^>]*>/i
    ) ??
    source.match(
      /<div[^>]*class=["'][^"']*\bartist\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
    )?.[1] ??
    "";
  let artistName = "";
  if (artistBlock) {
    const artistLinks = Array.from(
      artistBlock.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi),
      (m) => cleanText(m[1])
    ).filter(Boolean);
    artistName =
      artistLinks.length > 0
        ? Array.from(new Set(artistLinks)).join(", ")
        : cleanText(artistBlock);
  }

  // 앨범명 및 albumId
  const albumMatch = source.match(
    /<dt[^>]*>\s*앨범\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );
  const albumName = albumMatch ? cleanText(albumMatch[1]) : "";
  const albumIdFromDd = albumMatch
    ? albumMatch[1].match(/goAlbumDetail\(\s*['"]?(\d+)['"]?\s*\)/i)
    : null;
  const albumIdFallback = source.match(/goAlbumDetail\(\s*['"]?(\d+)['"]?\s*\)/i);
  const albumId = albumIdFromDd
    ? albumIdFromDd[1]
    : albumIdFallback
    ? albumIdFallback[1]
    : "";

  // FLAC 음질 정보
  const flacMatch = source.match(
    /<dt[^>]*>\s*FLAC\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );
  const flac = flacMatch ? cleanText(flacMatch[1]) : "";

  // 가사 (#d_video_summary 또는 .lyric)
  const lyricHtml =
    extractDivInnerHtml(source, /<div\b[^>]*id=["']d_video_summary["'][^>]*>/i) ??
    extractDivInnerHtml(
      source,
      /<div\b[^>]*class=["'][^"']*\blyric\b[^"']*["'][^>]*>/i
    ) ??
    source.match(/<div[^>]*id=["']d_video_summary["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ??
    source.match(/<div[^>]*class=["'][^"']*\blyric\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ??
    "";
  const lyrics = lyricHtml ? cleanMultilineText(lyricHtml) : "";

  // 참여진 (작사 / 작곡 / 편곡 등)
  const creditsMap = new Map();
  const personListMatch = source.match(
    /<ul[^>]*class=["'][^"']*\blist_person\b[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i
  );
  if (personListMatch) {
    const personItems = personListMatch[1].match(/<li\b[\s\S]*?<\/li>/gi) || [];
    for (const item of personItems) {
      const roleMatch = item.match(
        /<span[^>]*class=["'][^"']*\btype\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
      );
      const nameMatch =
        item.match(/<a[^>]*class=["'][^"']*\bartist_name\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
        item.match(/<div[^>]*class=["'][^"']*\bellipsis\s+artist\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);

      const role = roleMatch ? cleanText(roleMatch[1]) : "";
      const name = nameMatch ? cleanText(nameMatch[1]) : "";
      if (!role || !name) continue;

      if (!creditsMap.has(role)) {
        creditsMap.set(role, new Set());
      }
      creditsMap.get(role).add(name);
    }
  }

  const credits = Array.from(creditsMap.entries()).map(([role, nameSet]) => ({
    role,
    names: Array.from(nameSet),
  }));

  return {
    ...baseMeta,
    songTitle,
    artistName,
    albumId,
    albumName,
    flac,
    lyrics,
    credits,
  };
}

/**
 * 멜론 앨범 상세 HTML(album/detail.htm)에서 앨범 유형, 발매사(유통사), 기획사, 앨범 소개 등을 파싱합니다.
 */
export function parseMelonAlbumDetail(html) {
  const source = String(html || "");

  const albumTypeMatch = source.match(
    /<span[^>]*class=["'][^"']*\bgubun\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
  );
  const albumType = albumTypeMatch
    ? cleanText(albumTypeMatch[1]).replace(/^\[|\]$/g, "").trim()
    : "";

  const publisherMatch = source.match(
    /<dt[^>]*>\s*(?:발매사|유통사)\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );
  const agencyMatch = source.match(
    /<dt[^>]*>\s*기획사\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );
  const releaseDateMatch = source.match(
    /<dt[^>]*>\s*발매일\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );
  const genreMatch = source.match(
    /<dt[^>]*>\s*장르\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i
  );
  const descHtml =
    extractDivInnerHtml(
      source,
      /<div\b[^>]*class=["'][^"']*\bdtl_albuminfo\b[^"']*["'][^>]*>/i
    ) ??
    source.match(
      /<div[^>]*class=["'][^"']*\bdtl_albuminfo\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
    )?.[1] ??
    "";

  return {
    albumType,
    publisher: publisherMatch ? cleanText(publisherMatch[1]) : "",
    agency: agencyMatch ? cleanText(agencyMatch[1]) : "",
    releaseDate: releaseDateMatch ? cleanText(releaseDateMatch[1]) : "",
    genre: genreMatch ? cleanText(genreMatch[1]) : "",
    albumDescription: descHtml ? cleanMultilineText(descHtml) : "",
  };
}

/**
 * 멜론 곡 검색 페이지(search/song/index.htm) HTML에서 곡 목록을 파싱합니다.
 * keyword/index.json 결과가 30곡 미만일 때 부족분을 보충하는 데 사용합니다.
 */
export function parseMelonSongSearchHtml(html, limit = MAX_SEARCH_RESULTS) {
  const source = String(html || "");
  const tbodyMatch = source.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const rowsHtml = tbodyMatch ? tbodyMatch[1] : source;
  const rowMatches = rowsHtml.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];

  const tracks = [];
  const seenIds = new Set();

  for (const row of rowMatches) {
    if (tracks.length >= limit) break;

    const idMatch =
      row.match(/name=["']input_check["'][^>]*value=["'](\d+)["']/i) ||
      row.match(/value=["'](\d+)["'][^>]*name=["']input_check["']/i) ||
      row.match(/playSong\([^)]*,\s*['"]?(\d+)['"]?\s*\)/i);

    if (!idMatch) continue;
    const songId = idMatch[1];
    if (seenIds.has(songId)) continue;

    const titleMatch =
      row.match(/<a[^>]+class=["'][^"']*fc_gray[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
      row.match(/<a[^>]+playSong\([^)]*\)[^>]*>([\s\S]*?)<\/a>/i);
    const artistBlockMatch = row.match(
      /<div[^>]+id=["']artistName["'][^>]*>([\s\S]*?)<\/div>/i
    );
    const albumMatch = row.match(
      /<a[^>]+goAlbumDetail\([^)]*\)[^>]*>([\s\S]*?)<\/a>/i
    );

    const trackName = titleMatch ? cleanText(titleMatch[1]) : "";
    let artistName = "";
    if (artistBlockMatch) {
      const artistLinks = Array.from(
        artistBlockMatch[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi),
        (m) => cleanText(m[1])
      ).filter(Boolean);
      artistName =
        artistLinks.length > 0
          ? Array.from(new Set(artistLinks)).join(", ")
          : cleanText(artistBlockMatch[1]);
    }
    const albumName = albumMatch ? cleanText(albumMatch[1]) : "";

    if (!trackName) continue;

    seenIds.add(songId);
    tracks.push({
      id: `melon-${songId}`,
      trackName,
      artistName: artistName || "아티스트 정보 없음",
      albumName,
      artworkUrl: DEFAULT_ARTWORK_URL,
      musicUrl: `https://www.melon.com/song/detail.htm?songId=${songId}`,
    });
  }

  return tracks;
}

async function fetchMelonHtml(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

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
      throw new Error(`Melon 요청 실패 (${res.status})`);
    }

    return await res.text();
  } finally {
    clearTimeout(timer);
  }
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
    if (this._cache.has(songId)) {
      this._cache.delete(songId);
    } else if (this._cache.size >= this._maxSize) {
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
    const html = await fetchMelonHtml(url);
    return parseMelonSongMetadata(html);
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
        if (metadata.releaseYear !== null || metadata.genre || metadata.artworkUrl) {
          this._setCache(songId, metadata);
        }
        return metadata;
      })
      .catch((err) => {
        console.warn(`[metadata:melon warn] songId=${songId}:`, err.message);
        return { releaseDate: "", releaseYear: null, genre: "", artworkUrl: "" };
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

/**
 * [Proxy Pattern - Server-Side Track Detail Caching Proxy]
 * MelonTrackDetailCachingProxy
 *
 * 멜론 곡 상세(가사·장르·발매일·참여진)와 앨범 상세(발매사/유통사·기획사·앨범 소개)를
 * 결합해 반환하며, 곡 단위와 앨범 단위 캐시를 분리 관리해 동일 앨범 수록곡 조회 시
 * 중복 요청을 방지합니다.
 */
class MelonTrackDetailCachingProxy {
  constructor({
    ttlMs = METADATA_CACHE_TTL_MS,
    maxSize = DETAIL_CACHE_MAX_SIZE,
  } = {}) {
    this._ttlMs = ttlMs;
    this._maxSize = maxSize;
    this._detailCache = new Map();
    this._detailInFlight = new Map();
    this._albumCache = new Map();
    this._albumInFlight = new Map();
  }

  _getValidCached(cacheMap, key) {
    const entry = cacheMap.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      cacheMap.delete(key);
      return null;
    }

    cacheMap.delete(key);
    cacheMap.set(key, entry);
    return entry.value;
  }

  _setCache(cacheMap, key, value) {
    if (cacheMap.has(key)) {
      cacheMap.delete(key);
    } else if (cacheMap.size >= this._maxSize) {
      const oldestKey = cacheMap.keys().next().value;
      if (oldestKey !== undefined) {
        cacheMap.delete(oldestKey);
      }
    }
    cacheMap.set(key, {
      value,
      expiresAt: Date.now() + this._ttlMs,
    });
  }

  async getAlbumDetail(albumId) {
    if (!albumId) {
      return {
        albumType: "",
        publisher: "",
        agency: "",
        releaseDate: "",
        genre: "",
        albumDescription: "",
      };
    }

    const cached = this._getValidCached(this._albumCache, albumId);
    if (cached) return cached;

    if (this._albumInFlight.has(albumId)) {
      return this._albumInFlight.get(albumId);
    }

    const url = `https://www.melon.com/album/detail.htm?albumId=${encodeURIComponent(albumId)}`;
    const promise = fetchMelonHtml(url)
      .then((html) => {
        const parsed = parseMelonAlbumDetail(html);
        if (parsed.publisher || parsed.agency || parsed.albumType || parsed.albumDescription) {
          this._setCache(this._albumCache, albumId, parsed);
        }
        return parsed;
      })
      .catch((err) => {
        console.warn(`[detail:melon album warn] albumId=${albumId}:`, err.message);
        return {
          albumType: "",
          publisher: "",
          agency: "",
          releaseDate: "",
          genre: "",
          albumDescription: "",
        };
      })
      .finally(() => {
        this._albumInFlight.delete(albumId);
      });

    this._albumInFlight.set(albumId, promise);
    return promise;
  }

  async getTrackDetail(trackId) {
    const songId = extractSongId(trackId);
    if (!songId) {
      throw new Error("올바른 음원 ID 형식이 아닙니다.");
    }

    const cached = this._getValidCached(this._detailCache, songId);
    if (cached) return cached;

    if (this._detailInFlight.has(songId)) {
      return this._detailInFlight.get(songId);
    }

    const promise = (async () => {
      const songUrl = `https://www.melon.com/song/detail.htm?songId=${encodeURIComponent(songId)}`;
      const songHtml = await fetchMelonHtml(songUrl);
      const songDetail = parseMelonSongDetail(songHtml);
      const albumDetail = songDetail.albumId
        ? await this.getAlbumDetail(songDetail.albumId)
        : {
            albumType: "",
            publisher: "",
            agency: "",
            releaseDate: "",
            genre: "",
            albumDescription: "",
          };

      const releaseDate = songDetail.releaseDate || albumDetail.releaseDate || "";
      const yearMatch = releaseDate.match(/\b(19|20)\d{2}\b/);
      const releaseYear =
        songDetail.releaseYear ?? (yearMatch ? Number(yearMatch[0]) : null);

      const merged = {
        id: `melon-${songId}`,
        songId,
        songTitle: songDetail.songTitle,
        artistName: songDetail.artistName,
        albumId: songDetail.albumId,
        albumName: songDetail.albumName,
        albumType: albumDetail.albumType,
        artworkUrl: songDetail.artworkUrl || DEFAULT_ARTWORK_URL,
        releaseDate,
        releaseYear,
        genre: songDetail.genre || albumDetail.genre || "",
        publisher: albumDetail.publisher,
        agency: albumDetail.agency,
        flac: songDetail.flac,
        lyrics: songDetail.lyrics,
        credits: songDetail.credits,
        albumDescription: albumDetail.albumDescription,
        musicUrl: songUrl,
      };

      this._setCache(this._detailCache, songId, merged);
      return merged;
    })().finally(() => {
      this._detailInFlight.delete(songId);
    });

    this._detailInFlight.set(songId, promise);
    return promise;
  }
}

const melonMetadataProxy = new MelonMetadataCachingProxy();
const melonTrackDetailProxy = new MelonTrackDetailCachingProxy();

/**
 * 1차 검색: 멜론 자동완성 JSON API (앨범 커버 포함)
 */
async function searchMelonKeyword(query, timeoutMs = 8000) {
  const url = `https://www.melon.com/search/keyword/index.json?query=${encodeURIComponent(query)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let rawText = "";
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Referer: "https://www.melon.com/",
        Accept: "application/json, text/javascript, */*; q=0.01",
      },
    });

    if (!res.ok) {
      throw new Error(`Melon 요청 실패 (${res.status})`);
    }

    rawText = (await res.text()).trim();
  } finally {
    clearTimeout(timer);
  }

  const jsonText = rawText.startsWith("{")
    ? rawText
    : rawText.replace(/^[^(]+\(/, "").replace(/\);?$/, "");
  const data = JSON.parse(jsonText);
  const songs = data?.SONGCONTENTS || [];

  return songs
    .filter((item) => item && item.SONGID)
    .slice(0, MAX_SEARCH_RESULTS)
    .map((item) => {
      const artworkUrl = normalizeMelonImageUrl(item.ALBUMIMG) || DEFAULT_ARTWORK_URL;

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

/**
 * 2차 보충 검색: keyword/index.json 결과가 30곡 미만일 때
 * 멜론 곡 검색 페이지(search/song/index.htm)에서 최대 30곡까지 보충합니다.
 */
async function searchMelonSongPage(query, limit = MAX_SEARCH_RESULTS) {
  const url = `https://www.melon.com/search/song/index.htm?q=${encodeURIComponent(query)}&section=&searchGnbYn=Y&kkoSpl=Y&kkoDpType=`;
  const html = await fetchMelonHtml(url);
  return parseMelonSongSearchHtml(html, limit);
}

/**
 * 멜론(Melon) 단일 기준 음원 검색 (최대 30곡)
 * - 12곡을 넘어 보충된 곡들도 실제 앨범 커버를 즉시 표시할 수 있도록
 *   같은 앨범 커버 재사용 + Caching Proxy로 누락된 커버/메타데이터를 채워 반환합니다.
 */
async function searchMelon(query) {
  let primaryTracks = [];
  let primaryError = null;

  try {
    primaryTracks = await searchMelonKeyword(query);
  } catch (err) {
    primaryError = err;
    console.warn("[search:melon keyword warn]", err.message);
  }

  if (primaryTracks.length >= MAX_SEARCH_RESULTS) {
    return primaryTracks.slice(0, MAX_SEARCH_RESULTS);
  }

  const merged = [...primaryTracks];
  const seenIds = new Set(primaryTracks.map((track) => track.id));
  const albumCoverMap = new Map();

  for (const track of primaryTracks) {
    const coverKey = makeAlbumCoverKey(track.artistName, track.albumName);
    if (coverKey && track.artworkUrl && track.artworkUrl !== DEFAULT_ARTWORK_URL) {
      albumCoverMap.set(coverKey, track.artworkUrl);
    }
  }

  try {
    const extraTracks = await searchMelonSongPage(query, MAX_SEARCH_RESULTS);
    for (const track of extraTracks) {
      if (merged.length >= MAX_SEARCH_RESULTS) break;
      if (seenIds.has(track.id)) continue;
      seenIds.add(track.id);

      const coverKey = makeAlbumCoverKey(track.artistName, track.albumName);
      const reusedCover = coverKey ? albumCoverMap.get(coverKey) : "";
      merged.push({
        ...track,
        artworkUrl: reusedCover || track.artworkUrl,
      });
    }
  } catch (err) {
    if (primaryError) {
      throw primaryError;
    }
    console.warn("[search:melon supplement warn]", err.message);
  }

  // 앨범 커버가 기본 이미지인 보충 곡들은 Caching Proxy를 통해 실제 커버 및 메타데이터 보충
  const missingCoverIds = merged
    .filter((track) => !track.artworkUrl || track.artworkUrl === DEFAULT_ARTWORK_URL)
    .map((track) => track.id);

  if (missingCoverIds.length > 0) {
    const metadataMap = await melonMetadataProxy.getMetadataBatch(missingCoverIds);
    for (let i = 0; i < merged.length; i += 1) {
      const track = merged[i];
      const meta = metadataMap[track.id];
      if (!meta) continue;

      merged[i] = {
        ...track,
        artworkUrl: meta.artworkUrl || track.artworkUrl || DEFAULT_ARTWORK_URL,
        releaseDate: meta.releaseDate || track.releaseDate || "",
        releaseYear: meta.releaseYear ?? track.releaseYear ?? null,
        genre: meta.genre || track.genre || "",
      };
    }
  }

  const coverCount = merged.filter(
    (track) => track.artworkUrl && track.artworkUrl !== DEFAULT_ARTWORK_URL
  ).length;
  console.log(`[search:melon] "${query}" -> ${merged.length}건 (앨범 커버 ${coverCount}/${merged.length})`);

  return merged.slice(0, MAX_SEARCH_RESULTS);
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    const host = req.headers.host || `127.0.0.1:${PORT}`;
    url = new URL(req.url || "/", `http://${host}`);
  } catch {
    res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "잘못된 요청 URL입니다." }));
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/search") {
    const q = (url.searchParams.get("q") || "").trim();
    if (!q) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "검색어를 입력해주세요." }));
      return;
    }

    try {
      const tracks = await searchMelon(q);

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

  if (req.method === "GET" && url.pathname === "/api/tracks/detail") {
    const idParam = (url.searchParams.get("id") || "").trim();
    if (!idParam || !extractSongId(idParam)) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "올바른 음원 ID(id)를 입력해주세요." }));
      return;
    }

    try {
      const detail = await melonTrackDetailProxy.getTrackDetail(idParam);
      console.log(`[detail:melon] ${detail.id} 조회 완료`);

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ detail }));
    } catch (err) {
      console.error("[detail:melon error]", err);
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          error: "음원 상세 정보를 불러오는 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
        })
      );
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "Not Found" }));
});

if (process.env.MUREVIEW_SKIP_LISTEN !== "1") {
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`Music proxy server running on http://127.0.0.1:${PORT}`);
  });
}