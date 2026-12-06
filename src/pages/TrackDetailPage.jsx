import { useEffect, useState, useMemo, useCallback } from "react";
import { musicReviewFacade } from "../patterns/musicReviewFacade";
import { ReviewSorter, SORT_STRATEGIES } from "../patterns/reviewSortStrategy";

const LYRICS_PREVIEW_LINE_LIMIT = 18;
const ALBUM_DESC_PREVIEW_LENGTH = 360;

function formatRatingScore(score) {
  const numeric = Number(score || 0);
  return Number.isInteger(numeric) ? `${numeric}` : numeric.toFixed(1);
}

/**
 * 음원 상세 정보 전용 페이지 (SettingsPage와 동일한 전용 페이지 구조)
 * - 멜론에서 추출한 가사, 앨범명, 발매일, 장르, 발매사(유통사), 기획사, FLAC, 참여진, 앨범 소개를 표시합니다.
 * - 이 곡에 등록된 사용자 리뷰를 정렬·열람하고 리뷰 작성 모달로 바로 이어질 수 있습니다.
 */
export default function TrackDetailPage({
  track,
  user,
  trackReviews = [],
  averageRating = 0,
  reviewCount = 0,
  onBack,
  onOpenReviewModal,
  onDeleteReview,
}) {
  const trackId = track?.id || "";

  const [detail, setDetail] = useState(() =>
    trackId ? musicReviewFacade.getCachedTrackDetail(trackId) : null
  );
  const [isLoading, setIsLoading] = useState(
    () => Boolean(trackId) && !musicReviewFacade.getCachedTrackDetail(trackId)
  );
  const [errorMsg, setErrorMsg] = useState("");
  const [isLyricsExpanded, setIsLyricsExpanded] = useState(false);
  const [isAlbumDescExpanded, setIsAlbumDescExpanded] = useState(false);
  const [reviewSortType, setReviewSortType] = useState("latest");

  const loadTrackDetail = useCallback(async (targetId) => {
    if (!targetId) return;

    const cached = musicReviewFacade.getCachedTrackDetail(targetId);
    if (cached) {
      setDetail(cached);
      setIsLoading(false);
      setErrorMsg("");
      return;
    }

    try {
      setIsLoading(true);
      setErrorMsg("");
      const fetched = await musicReviewFacade.getTrackDetail(targetId);
      setDetail(fetched);
    } catch (err) {
      setErrorMsg(
        err.message || "음원 상세 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요."
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    setIsLyricsExpanded(false);
    setIsAlbumDescExpanded(false);
    setReviewSortType("latest");

    if (!trackId) {
      setDetail(null);
      setIsLoading(false);
      setErrorMsg("");
      return;
    }

    let isCancelled = false;
    const cached = musicReviewFacade.getCachedTrackDetail(trackId);
    if (cached) {
      setDetail(cached);
      setIsLoading(false);
      setErrorMsg("");
      return undefined;
    }

    setDetail(null);
    setIsLoading(true);
    setErrorMsg("");

    musicReviewFacade
      .getTrackDetail(trackId)
      .then((fetched) => {
        if (!isCancelled) {
          setDetail(fetched);
        }
      })
      .catch((err) => {
        if (!isCancelled) {
          setErrorMsg(
            err.message || "음원 상세 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요."
          );
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [trackId]);

  const sortedTrackReviews = useMemo(() => {
    const sorter = new ReviewSorter(
      SORT_STRATEGIES[reviewSortType] || SORT_STRATEGIES.latest
    );
    return sorter.execute(trackReviews);
  }, [trackReviews, reviewSortType]);

  if (!track) {
    return (
      <section className="track-detail-section">
        <div className="container">
          <div className="settings-card">
            <p className="settings-empty">선택된 음원 정보가 없습니다.</p>
            <button type="button" className="btn btn-default" onClick={onBack}>
              홈으로 돌아가기
            </button>
          </div>
        </div>
      </section>
    );
  }

  const displayTitle = detail?.songTitle || track.trackName || "제목 정보 없음";
  const displayArtist = detail?.artistName || track.artistName || "아티스트 정보 없음";
  const displayAlbum = detail?.albumName || track.albumName || "";
  const displayArtwork =
    (detail?.artworkUrl && detail.artworkUrl !== "/img/featured_item_1.jpg"
      ? detail.artworkUrl
      : track.artworkUrl) || "/img/featured_item_1.jpg";
  const displayReleaseDate =
    detail?.releaseDate ||
    track.releaseDate ||
    (track.releaseYear ? `${track.releaseYear}년` : "");
  const displayGenre = detail?.genre || track.genre || "";
  const displayPublisher = detail?.publisher || "";
  const displayAgency = detail?.agency || "";
  const displayFlac = detail?.flac || "";
  const displayAlbumType = detail?.albumType || "";
  const displayLyrics = detail?.lyrics || "";
  const displayCredits = Array.isArray(detail?.credits) ? detail.credits : [];
  const displayAlbumDescription = detail?.albumDescription || "";

  const lyricsLines = displayLyrics ? displayLyrics.split("\n") : [];
  const hasLongLyrics = lyricsLines.length > LYRICS_PREVIEW_LINE_LIMIT;
  const visibleLyrics =
    hasLongLyrics && !isLyricsExpanded
      ? lyricsLines.slice(0, LYRICS_PREVIEW_LINE_LIMIT).join("\n")
      : displayLyrics;

  const hasLongAlbumDesc =
    displayAlbumDescription.length > ALBUM_DESC_PREVIEW_LENGTH;
  const visibleAlbumDesc =
    hasLongAlbumDesc && !isAlbumDescExpanded
      ? `${displayAlbumDescription.slice(0, ALBUM_DESC_PREVIEW_LENGTH)}...`
      : displayAlbumDescription;

  const mergedTrackForModal = {
    ...track,
    trackName: displayTitle,
    artistName: displayArtist,
    albumName: displayAlbum,
    artworkUrl: displayArtwork,
    releaseDate: displayReleaseDate,
    genre: displayGenre,
  };

  const metadataRows = [
    { label: "앨범", value: displayAlbum || "정보 없음" },
    { label: "발매일", value: displayReleaseDate || (isLoading ? "불러오는 중..." : "정보 없음") },
    { label: "장르", value: displayGenre || (isLoading ? "불러오는 중..." : "정보 없음") },
    { label: "발매사 (유통사)", value: displayPublisher || (isLoading ? "불러오는 중..." : "정보 없음") },
    { label: "기획사", value: displayAgency || (isLoading ? "불러오는 중..." : "정보 없음") },
    ...(displayFlac ? [{ label: "음질", value: displayFlac }] : []),
  ];

  return (
    <section className="track-detail-section">
      <div className="container">
        {/* 상단 헤더 (SettingsPage와 동일한 구조) */}
        <div className="settings-header">
          <div>
            <span className="settings-eyebrow">Track Info</span>
            <h2>음원 상세 정보</h2>
          </div>
          <button type="button" className="btn btn-default" onClick={onBack}>
            검색 결과로 돌아가기
          </button>
        </div>

        {errorMsg && (
          <div className="alert alert-danger track-detail-alert">
            <span>{errorMsg}</span>
            <button
              type="button"
              className="btn btn-default btn-xs"
              onClick={() => loadTrackDetail(trackId)}
            >
              다시 시도
            </button>
          </div>
        )}

        {/* 1. 음원 기본 정보 Hero 카드 */}
        <div className="track-detail-hero">
          <div className="track-detail-cover-wrap">
            <img
              className="track-detail-cover"
              src={displayArtwork}
              alt={displayTitle}
              referrerPolicy="no-referrer"
            />
          </div>

          <div className="track-detail-hero-body">
            <div className="track-detail-title-row">
              {displayAlbumType && (
                <span className="track-detail-type-badge">{displayAlbumType}</span>
              )}
              <h3 className="track-detail-title">{displayTitle}</h3>
            </div>
            <p className="track-detail-artist">{displayArtist}</p>

            <div className="track-detail-rating-bar">
              <span className="review-star-icon">★</span>
              <strong>{formatRatingScore(averageRating)}점</strong>
              <span className="track-detail-rating-count">
                ({reviewCount}개의 리뷰)
              </span>
            </div>

            <dl className="track-detail-meta-grid">
              {metadataRows.map((row) => (
                <div className="track-detail-meta-item" key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>

            <div className="track-detail-actions">
              {onOpenReviewModal && (
                <button
                  type="button"
                  className="btn btn-primary settings-submit-btn"
                  onClick={() => onOpenReviewModal(mergedTrackForModal)}
                >
                  리뷰 작성 · 전체 리뷰 보기
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2. 가사 + 참여진/앨범 소개 영역 */}
        <div className="track-detail-grid">
          {/* 가사 카드 */}
          <div className="settings-card track-detail-card">
            <div className="track-detail-card-header">
              <h3>가사</h3>
              {hasLongLyrics && (
                <button
                  type="button"
                  className="btn btn-default btn-xs"
                  onClick={() => setIsLyricsExpanded((prev) => !prev)}
                >
                  {isLyricsExpanded ? "가사 접기" : "전체 가사 펼치기"}
                </button>
              )}
            </div>

            {isLoading && !displayLyrics ? (
              <p className="track-detail-status">가사 정보를 불러오는 중입니다...</p>
            ) : displayLyrics ? (
              <>
                <div
                  className={`track-detail-lyrics ${
                    hasLongLyrics && !isLyricsExpanded ? "collapsed" : ""
                  }`}
                >
                  {visibleLyrics}
                </div>
                {hasLongLyrics && (
                  <button
                    type="button"
                    className="track-detail-expand-btn"
                    onClick={() => setIsLyricsExpanded((prev) => !prev)}
                  >
                    {isLyricsExpanded ? "접기 ▲" : "펼쳐보기 ▼"}
                  </button>
                )}
              </>
            ) : (
              <p className="track-detail-empty">
                등록된 가사가 없습니다. (연주곡이거나 가사 미제공 음원일 수 있습니다.)
              </p>
            )}
          </div>

          {/* 우측 보조 정보 컬럼: 참여진 + 앨범 소개 */}
          <div className="track-detail-side-col">
            <div className="settings-card track-detail-card">
              <div className="track-detail-card-header">
                <h3>참여진 (작사 · 작곡 · 편곡)</h3>
              </div>

              {isLoading && displayCredits.length === 0 ? (
                <p className="track-detail-status">참여진 정보를 불러오는 중입니다...</p>
              ) : displayCredits.length > 0 ? (
                <div className="track-detail-credits">
                  {displayCredits.map((group) => (
                    <div className="track-detail-credit-group" key={group.role}>
                      <span className="track-detail-credit-role">{group.role}</span>
                      <div className="track-detail-credit-names">
                        {group.names.map((name) => (
                          <span className="track-detail-credit-chip" key={`${group.role}-${name}`}>
                            {name}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="track-detail-empty">등록된 참여진 정보가 없습니다.</p>
              )}
            </div>

            {(isLoading || displayAlbumDescription) && (
              <div className="settings-card track-detail-card">
                <div className="track-detail-card-header">
                  <h3>앨범 소개</h3>
                </div>

                {isLoading && !displayAlbumDescription ? (
                  <p className="track-detail-status">앨범 소개를 불러오는 중입니다...</p>
                ) : (
                  <>
                    <div className="track-detail-album-desc">{visibleAlbumDesc}</div>
                    {hasLongAlbumDesc && (
                      <button
                        type="button"
                        className="track-detail-expand-btn"
                        onClick={() => setIsAlbumDescExpanded((prev) => !prev)}
                      >
                        {isAlbumDescExpanded ? "접기 ▲" : "더 보기 ▼"}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 3. 이 곡의 Mureview 사용자 리뷰 */}
        <div className="settings-card track-detail-reviews-card">
          <div className="track-detail-card-header">
            <h3>이 곡의 리뷰 ({reviewCount})</h3>
            {trackReviews.length > 0 && (
              <div className="track-detail-sort-group">
                {[
                  { key: "latest", label: "최신순" },
                  { key: "highRating", label: "별점 높은순" },
                  { key: "lowRating", label: "별점 낮은순" },
                ].map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={`btn btn-xs ${
                      reviewSortType === option.key ? "btn-primary" : "btn-default"
                    }`}
                    onClick={() => setReviewSortType(option.key)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {trackReviews.length === 0 ? (
            <p className="track-detail-empty">
              아직 이 곡에 등록된 리뷰가 없습니다. 상단의 &apos;리뷰 작성&apos; 버튼으로 첫 평가를 남겨보세요!
            </p>
          ) : (
            <div className="review-modal-list">
              {sortedTrackReviews.map((item) => (
                <div className="review-modal-item" key={item.id}>
                  <div className="review-modal-item-top">
                    <span className="review-modal-author">
                      작성자: {item.authorName}
                    </span>
                    <span className="review-modal-item-rating">
                      {"★".repeat(item.rating)}
                      <span className="review-modal-item-rating-num">
                        {item.rating}점
                      </span>
                    </span>
                  </div>
                  <p className="review-modal-item-comment">{item.comment}</p>
                  {user && user.uid === item.ownerId && onDeleteReview && (
                    <div className="review-modal-item-actions">
                      <button
                        type="button"
                        className="btn btn-default btn-xs my-review-delete-btn"
                        onClick={() => onDeleteReview(item.id)}
                      >
                        내 리뷰 삭제하기
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}