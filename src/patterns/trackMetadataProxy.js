/**
 * [Proxy Pattern - Caching Proxy]
 * TrackMetadataProxy
 *
 * 곡별 메타데이터(발매 연도, 발매일, 장르) 및 음원 상세 정보(가사, 유통사, 기획사, 참여진 등)
 * 조회 요청을 가로채 클라이언트 메모리 캐시에 저장된 곡은 재요청하지 않고,
 * 캐시에 없는 곡만 선별하여 백엔드(/api/tracks/metadata, /api/tracks/detail)에 지연(Lazy) 요청합니다.
 */

const MAX_IDS_PER_REQUEST = 30;
const DEFAULT_ARTWORK_URL = "/img/featured_item_1.jpg";

async function parseJsonSafely(response, fallbackErrorMessage) {
  const rawText = await response.text();
  let data = null;

  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw new Error((data && data.error) || fallbackErrorMessage);
  }

  if (!data || typeof data !== "object") {
    throw new Error(fallbackErrorMessage);
  }

  return data;
}

// RealSubject: 실제 백엔드 메타데이터 / 상세 정보 API 호출기
class RemoteTrackMetadataService {
  async fetchMetadataByIds(trackIds = []) {
    if (!Array.isArray(trackIds) || trackIds.length === 0) {
      return {};
    }

    const uniqueIds = Array.from(
      new Set(trackIds.map((id) => String(id || "").trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0) {
      return {};
    }

    const mergedMetadata = {};
    for (let i = 0; i < uniqueIds.length; i += MAX_IDS_PER_REQUEST) {
      const chunk = uniqueIds.slice(i, i + MAX_IDS_PER_REQUEST);
      const query = encodeURIComponent(chunk.join(","));
      const response = await fetch(`/api/tracks/metadata?ids=${query}`);
      const data = await parseJsonSafely(
        response,
        "음원 상세 정보를 불러오지 못했습니다."
      );
      Object.assign(mergedMetadata, data.metadata || {});
    }

    return mergedMetadata;
  }

  async fetchTrackDetail(trackId) {
    if (!trackId) {
      throw new Error("조회할 음원 ID가 없습니다.");
    }

    const response = await fetch(
      `/api/tracks/detail?id=${encodeURIComponent(trackId)}`
    );
    const data = await parseJsonSafely(
      response,
      "음원 상세 정보를 불러오지 못했습니다."
    );

    return data.detail || null;
  }
}

// Proxy: 캐싱 및 중복 요청 방지를 담당하는 프록시
export class TrackMetadataProxy {
  constructor(remoteService = new RemoteTrackMetadataService()) {
    this._remoteService = remoteService;
    this._cache = new Map();
    this._inFlight = new Map();
    this._detailCache = new Map();
    this._detailInFlight = new Map();
  }

  hasCached(trackId) {
    return this._cache.has(trackId);
  }

  getCached(trackId) {
    return this._cache.get(trackId) || null;
  }

  getCachedTrackDetail(trackId) {
    return this._detailCache.get(trackId) || null;
  }

  /**
   * 캐시에 없는 trackId만 추려 백엔드에 요청하고,
   * 모든 트랙에 releaseDate / releaseYear / genre를 병합해 반환합니다.
   */
  async enrichTracks(tracks = []) {
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return [];
    }

    const missingIds = [];
    const pendingPromises = [];

    for (const track of tracks) {
      if (!track || !track.id) continue;
      if (this._cache.has(track.id)) continue;

      if (this._inFlight.has(track.id)) {
        pendingPromises.push(this._inFlight.get(track.id));
      } else {
        missingIds.push(track.id);
      }
    }

    if (missingIds.length > 0) {
      const batchPromise = this._remoteService
        .fetchMetadataByIds(missingIds)
        .then((metadataMap) => {
          missingIds.forEach((id) => {
            const info = metadataMap[id];
            if (
              info &&
              (info.releaseDate ||
                info.releaseYear !== null ||
                info.genre ||
                info.artworkUrl)
            ) {
              this._cache.set(id, {
                releaseDate: info.releaseDate || "",
                releaseYear: info.releaseYear ?? null,
                genre: info.genre || "",
                artworkUrl: info.artworkUrl || "",
              });
            }
          });
          return metadataMap;
        })
        .finally(() => {
          missingIds.forEach((id) => this._inFlight.delete(id));
        });

      missingIds.forEach((id) => this._inFlight.set(id, batchPromise));
      pendingPromises.push(batchPromise);
    }

    if (pendingPromises.length > 0) {
      await Promise.all(pendingPromises);
    }

    return this.mergeCachedMetadata(tracks);
  }

  /**
   * 특정 곡의 전체 상세 정보(가사, 앨범명, 장르, 발매사/유통사, 기획사, 참여진 등)를
   * 클라이언트 캐싱 프록시를 통해 조회합니다.
   */
  async getTrackDetail(trackId) {
    if (!trackId) {
      throw new Error("조회할 음원 정보가 올바르지 않습니다.");
    }

    if (this._detailCache.has(trackId)) {
      return this._detailCache.get(trackId);
    }

    if (this._detailInFlight.has(trackId)) {
      return this._detailInFlight.get(trackId);
    }

    const promise = this._remoteService
      .fetchTrackDetail(trackId)
      .then((detail) => {
        if (detail) {
          this._detailCache.set(trackId, detail);
          // 기본 메타데이터 캐시도 함께 동기화해 상세 필터 재사용성 향상
          if (
            detail.releaseDate ||
            detail.releaseYear !== null ||
            detail.genre ||
            detail.artworkUrl
          ) {
            this._cache.set(trackId, {
              releaseDate: detail.releaseDate || "",
              releaseYear: detail.releaseYear ?? null,
              genre: detail.genre || "",
              artworkUrl:
                detail.artworkUrl && detail.artworkUrl !== DEFAULT_ARTWORK_URL
                  ? detail.artworkUrl
                  : "",
            });
          }
        }
        return detail;
      })
      .finally(() => {
        this._detailInFlight.delete(trackId);
      });

    this._detailInFlight.set(trackId, promise);
    return promise;
  }

  /**
   * 네트워크 호출 없이 현재 캐시에 있는 메타데이터만 즉시 병합합니다.
   */
  mergeCachedMetadata(tracks = []) {
    return tracks.map((track) => {
      const cached = this._cache.get(track.id);
      if (!cached) {
        return track;
      }
      const nextArtworkUrl =
        (!track.artworkUrl || track.artworkUrl === DEFAULT_ARTWORK_URL) &&
        cached.artworkUrl
          ? cached.artworkUrl
          : track.artworkUrl;

      return {
        ...track,
        artworkUrl: nextArtworkUrl,
        releaseDate: cached.releaseDate || track.releaseDate || "",
        releaseYear: cached.releaseYear ?? track.releaseYear ?? null,
        genre: cached.genre || track.genre || "",
      };
    });
  }

  clearCache() {
    this._cache.clear();
    this._detailCache.clear();
  }
}

export const trackMetadataProxy = new TrackMetadataProxy();