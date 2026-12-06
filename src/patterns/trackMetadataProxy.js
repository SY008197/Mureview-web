/**
 * [Proxy Pattern - Caching Proxy]
 * TrackMetadataProxy
 *
 * 곡별 상세 메타데이터(발매 연도, 발매일, 장르) 조회 요청을 가로채
 * 클라이언트 메모리 캐시에 저장된 곡은 재요청하지 않고,
 * 캐시에 없는 곡만 선별하여 백엔드(/api/tracks/metadata)에 지연(Lazy) 요청합니다.
 */

// RealSubject: 실제 백엔드 메타데이터 API 호출기
class RemoteTrackMetadataService {
  async fetchMetadataByIds(trackIds = []) {
    if (!Array.isArray(trackIds) || trackIds.length === 0) {
      return {};
    }

    const query = encodeURIComponent(trackIds.join(","));
    const response = await fetch(`/api/tracks/metadata?ids=${query}`);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "음원 상세 정보를 불러오지 못했습니다.");
    }

    return data.metadata || {};
  }
}

// Proxy: 캐싱 및 중복 요청 방지를 담당하는 프록시
export class TrackMetadataProxy {
  constructor(remoteService = new RemoteTrackMetadataService()) {
    this._remoteService = remoteService;
    this._cache = new Map();
    this._inFlight = new Map();
  }

  hasCached(trackId) {
    return this._cache.has(trackId);
  }

  getCached(trackId) {
    return this._cache.get(trackId) || null;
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
            const info = metadataMap[id] || {
              releaseDate: "",
              releaseYear: null,
              genre: "",
            };
            this._cache.set(id, info);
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
   * 네트워크 호출 없이 현재 캐시에 있는 메타데이터만 즉시 병합합니다.
   */
  mergeCachedMetadata(tracks = []) {
    return tracks.map((track) => {
      const cached = this._cache.get(track.id);
      if (!cached) {
        return track;
      }
      return {
        ...track,
        releaseDate: cached.releaseDate || track.releaseDate || "",
        releaseYear: cached.releaseYear ?? track.releaseYear ?? null,
        genre: cached.genre || track.genre || "",
      };
    });
  }

  clearCache() {
    this._cache.clear();
  }
}

export const trackMetadataProxy = new TrackMetadataProxy();