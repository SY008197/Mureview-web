import { reviewRepository } from "../repositories/reviewRepository";
import { accountSettingsManager } from "../services/accountSettingsManager";
import { ReviewFactory } from "./reviewFactory";
import { reviewValidationChain } from "./reviewValidationChain";
import { TrackFilterBuilder } from "./trackFilterBuilder";
import { trackMetadataProxy } from "./trackMetadataProxy";

/**
 * [Facade Pattern]
 * MusicReviewFacade
 *
 * 복잡한 하위 서브시스템들(음원 검색 API, 메타데이터/상세정보 캐싱 프록시, 검색 필터 빌더/명세,
 * 계정 프로필 싱글톤, 리뷰 팩토리, Firestore 리포지토리)을
 * 하나의 단순한 인터페이스로 감싸 UI 클라이언트(App.jsx, TrackDetailPage.jsx)와의 결합도를 낮춥니다.
 *
 * 캡슐화하는 서브시스템:
 *  1. 멜론 검색 API (/api/search)
 *  2. trackMetadataProxy (발매 연도·장르·상세 정보 지연 조회 및 캐싱 프록시)
 *  3. TrackFilterBuilder + TrackSpecification (다중 조건 검색 필터)
 *  4. accountSettingsManager (로그인 사용자 프로필 싱글톤)
 *  5. ReviewFactory (리뷰 및 평점 요약 객체 생성 팩토리)
 *  6. reviewRepository (Firestore 리뷰 저장소)
 */
export class MusicReviewFacade {
  constructor({
    repository = reviewRepository,
    settingsManager = accountSettingsManager,
    factory = ReviewFactory,
    metadataProxy = trackMetadataProxy,
    validationChain = reviewValidationChain,
  } = {}) {
    this._repository = repository;
    this._settingsManager = settingsManager;
    this._factory = factory;
    this._metadataProxy = metadataProxy;
    this._validationChain = validationChain;
  }

  /** 전체 리뷰 목록 조회 */
  async getAllReviews() {
    return this._repository.getAllReviews();
  }

  /**
   * 멜론 음원 검색 + 각 곡의 평균 평점 결합 (리뷰 없는 곡은 0점으로 초기화)
   * 이미 클라이언트에 캐시된 메타데이터(발매 연도, 장르)가 있으면 즉시 함께 병합합니다.
   */
  async searchTracksWithRatings(query, existingReviews = null) {
    const trimmedQuery = String(query || "").trim();
    if (!trimmedQuery) {
      return [];
    }

    // Subsystem 1: 멜론 검색 API 호출
    const response = await fetch(`/api/search?q=${encodeURIComponent(trimmedQuery)}`);
    const rawText = await response.text();
    let data = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }
    }

    if (!response.ok || !data || typeof data !== "object") {
      throw new Error(
        (data && data.error) ||
          "검색 서버 응답을 처리할 수 없습니다. 잠시 후 다시 시도해주세요."
      );
    }

    const tracks = this._metadataProxy.mergeCachedMetadata(data.results || []);
    // Subsystem 6: 기존 리뷰 목록 확보
    const allReviews = Array.isArray(existingReviews)
      ? existingReviews
      : await this._repository.getAllReviews();

    return this.attachRatingsToTracks(tracks, allReviews);
  }

  /**
   * 상세 필터 사용 시 곡별 발매 연도·장르 메타데이터를 Caching Proxy로 지연 조회합니다.
   */
  async enrichTracksWithMetadata(tracks = []) {
    return this._metadataProxy.enrichTracks(tracks);
  }

  /**
   * 음원 상세 정보 페이지용 전체 메타데이터(가사, 앨범명, 장르, 발매사/유통사, 기획사, 참여진 등)를
   * Caching Proxy를 통해 조회합니다.
   */
  async getTrackDetail(trackId) {
    return this._metadataProxy.getTrackDetail(trackId);
  }

  /**
   * 네트워크 요청 없이 캐시된 음원 상세 정보가 있으면 즉시 반환합니다.
   */
  getCachedTrackDetail(trackId) {
    return this._metadataProxy.getCachedTrackDetail(trackId);
  }

  /**
   * Builder + Composite Specification 패턴으로 검색 결과에 상세 필터를 적용합니다.
   */
  filterTracks(tracks = [], filterState = {}) {
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return [];
    }
    const specification = TrackFilterBuilder.fromFilterState(filterState);
    return tracks.filter((track) => specification.isSatisfiedBy(track));
  }

  /**
   * 검색된 트랙 배열에 최신 리뷰 기준 평균 평점(0점 초기화 포함)을 매핑
   */
  attachRatingsToTracks(tracks = [], allReviews = []) {
    const reviewsByTrackId = new Map();

    allReviews.forEach((review) => {
      if (!review || !review.trackId) return;
      const list = reviewsByTrackId.get(review.trackId) || [];
      list.push(review);
      reviewsByTrackId.set(review.trackId, list);
    });

    return tracks.map((track) => {
      const trackReviews = reviewsByTrackId.get(track.id) || [];
      // Subsystem 5: Factory로 평점 요약 객체 생성
      const summary = this._factory.createRatingSummary(trackReviews);

      return {
        ...track,
        averageRating: summary.averageRating,
        reviewCount: summary.reviewCount,
      };
    });
  }

  /**
   * 특정 곡 팝업용 리뷰 목록, 평균 평점, 현재 사용자 중복 작성 여부 조회
   * (비로그인 사용자도 열람 가능)
   */
  getTrackReviewSummary(trackId, allReviews = [], currentUser = null) {
    const trackReviews = allReviews.filter(
      (review) => review && review.trackId === trackId
    );
    const summary = this._factory.createRatingSummary(trackReviews);
    const hasUserReviewed = Boolean(
      currentUser &&
        trackReviews.some((review) => review.ownerId === currentUser.uid)
    );

    return {
      reviews: trackReviews,
      averageRating: summary.averageRating,
      reviewCount: summary.reviewCount,
      hasUserReviewed,
    };
  }

  /**
   * 특정 멜론 곡에 리뷰 등록 (Chain of Responsibility 단일 검증 -> 팩토리 생성 -> DB 저장 -> 최신 목록 반환)
   */
  async submitTrackReview({ track, user, rating, comment }) {
    const alreadyReviewed =
      user && user.uid && track && track.id
        ? await this._repository.hasUserReviewedTrack(track.id, user.uid)
        : false;

    const validation = this._validationChain.handle({
      user,
      hasUserReviewed: alreadyReviewed,
      rating,
      comment,
    });
    if (!validation.valid) {
      throw new Error(validation.message);
    }

    // Subsystem 4: 싱글톤에서 최신 사용자 프로필 조회
    const profile = this._settingsManager.getSnapshot();

    // Subsystem 5: 팩토리로 검증된 TrackReview 도메인 객체 생성
    const trackReview = this._factory.createTrackReview({
      track,
      user,
      profile,
      rating,
      comment,
    });

    // Subsystem 6: Firestore 저장 후 최신 전체 리뷰 목록 반환
    await this._repository.createReview(trackReview.toFirestoreData());
    return this._repository.getAllReviews();
  }

  /** 리뷰 삭제 후 최신 전체 리뷰 목록 반환 */
  async deleteReview(reviewId) {
    await this._repository.deleteReview(reviewId);
    return this._repository.getAllReviews();
  }
}

export const musicReviewFacade = new MusicReviewFacade();