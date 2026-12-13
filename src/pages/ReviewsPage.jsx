import { useMemo, useState } from "react";
import { ReviewSorter, SORT_STRATEGIES } from "../patterns/reviewSortStrategy";
import { formatReviewDateTime } from "../utils/formatDateTime";

const REVIEWS_PER_PAGE = 15;

const SORT_OPTIONS = [
  { key: "latest", label: "최신순" },
  { key: "highRating", label: "별점 높은순" },
  { key: "lowRating", label: "별점 낮은순" },
  { key: "title", label: "곡 제목순" },
];

function clampStarCount(rating) {
  return Math.min(5, Math.max(0, Math.round(Number(rating) || 0)));
}

function handleArtworkFallback(e) {
  e.currentTarget.onerror = null;
  e.currentTarget.src = "/img/featured_item_1.jpg";
}

export default function ReviewsPage({
  reviews = [],
  loading = false,
  user = null,
  onOpenTrackDetail,
  onDeleteReview,
}) {
  const [sortType, setSortType] = useState("latest");
  const [currentPage, setCurrentPage] = useState(1);

  const sortedReviews = useMemo(() => {
    const sorter = new ReviewSorter(SORT_STRATEGIES[sortType]);
    return sorter.execute(reviews);
  }, [reviews, sortType]);

  const totalPages = Math.max(
    1,
    Math.ceil(sortedReviews.length / REVIEWS_PER_PAGE)
  );
  const safePage = Math.min(currentPage, totalPages);

  const paginatedReviews = useMemo(() => {
    const startIndex = (safePage - 1) * REVIEWS_PER_PAGE;
    return sortedReviews.slice(startIndex, startIndex + REVIEWS_PER_PAGE);
  }, [sortedReviews, safePage]);

  const handleSortChange = (nextSortType) => {
    setSortType(nextSortType);
    setCurrentPage(1);
  };

  const handlePageChange = (nextPage) => {
    const clamped = Math.max(1, Math.min(nextPage, totalPages));
    setCurrentPage(clamped);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <section className="featured-places reviews-tab-section">
      <div className="container">
        <div className="section-heading">
          <span>Reviews</span>
          <h2>최근 노래 평가 모아보기</h2>
          {!loading && reviews.length > 0 && (
            <p className="reviews-tab-summary">
              전체 <strong>{sortedReviews.length}개</strong>의 리뷰 ·{" "}
              {safePage} / {totalPages} 페이지 (페이지당 {REVIEWS_PER_PAGE}개)
            </p>
          )}
        </div>

        {loading ? (
          <p style={{ textAlign: "center" }}>데이터를 불러오는 중입니다...</p>
        ) : reviews.length === 0 ? (
          <p style={{ textAlign: "center" }}>
            아직 등록된 노래 평가가 없습니다. 홈에서 원하는 곡을 검색해 첫 평가를
            남겨보세요!
          </p>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                gap: "8px",
                justifyContent: "flex-end",
                marginBottom: "20px",
                flexWrap: "wrap",
              }}
            >
              {SORT_OPTIONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={`btn ${
                    sortType === option.key ? "btn-primary" : "btn-default"
                  }`}
                  onClick={() => handleSortChange(option.key)}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="row">
              {paginatedReviews.map((item) => {
                const starCount = clampStarCount(item.rating);
                const isClickable = Boolean(item.trackId && onOpenTrackDetail);

                return (
                  <div className="col-md-4 col-sm-6 col-xs-12" key={item.id}>
                    <div className="featured-item">
                      <div
                        className={`thumb ${
                          isClickable ? "recent-review-thumb-clickable" : ""
                        }`}
                        role={isClickable ? "button" : undefined}
                        tabIndex={isClickable ? 0 : undefined}
                        title={isClickable ? "음원 상세 정보 보기" : undefined}
                        onClick={
                          isClickable
                            ? () => onOpenTrackDetail(item)
                            : undefined
                        }
                        onKeyDown={
                          isClickable
                            ? (e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  onOpenTrackDetail(item);
                                }
                              }
                            : undefined
                        }
                      >
                        <img
                          src={item.artworkUrl || "/img/featured_item_1.jpg"}
                          alt={item.songTitle}
                          referrerPolicy="no-referrer"
                          onError={handleArtworkFallback}
                        />
                        <div className="overlay-content">
                          <div
                            className="recent-review-stars"
                            aria-label={`별점 ${starCount}점`}
                          >
                            {Array.from({ length: starCount }).map((_, idx) => (
                              <svg
                                key={idx}
                                className="recent-review-star"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                              >
                                <path d="M12 2.6c.4 0 .77.22.95.58l2.53 5.13 5.66.82c.86.13 1.2 1.18.58 1.79l-4.1 3.99.97 5.64c.15.86-.75 1.51-1.52 1.1L12 18.99l-5.07 2.66c-.77.41-1.67-.24-1.52-1.1l.97-5.64-4.1-3.99c-.62-.61-.28-1.66.58-1.79l5.66-.82 2.53-5.13c.18-.36.55-.58.95-.58z" />
                              </svg>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="down-content">
                        <h4
                          className={
                            isClickable ? "recent-review-title-clickable" : undefined
                          }
                          onClick={
                            isClickable
                              ? () => onOpenTrackDetail(item)
                              : undefined
                          }
                        >
                          {item.songTitle}
                        </h4>
                        <span className="recent-review-artist">
                          {item.artist}
                        </span>
                        <span className="recent-review-author">
                          작성자: {item.authorName}
                        </span>
                        <span className="review-date">
                          {formatReviewDateTime(item.createdAt)}
                        </span>
                        <p className="recent-review-comment">{item.comment}</p>
                        {user && user.uid === item.ownerId && onDeleteReview && (
                          <div className="row">
                            <div className="col-md-12">
                              <div className="text-button">
                                <a
                                  href="#delete"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    onDeleteReview(item.id);
                                  }}
                                >
                                  내 리뷰 삭제하기
                                </a>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <nav
              className="search-pagination reviews-tab-pagination"
              aria-label="리뷰 목록 페이지 이동"
            >
              <button
                type="button"
                className="search-page-btn"
                disabled={safePage <= 1}
                onClick={() => handlePageChange(safePage - 1)}
              >
                이전
              </button>

              {Array.from({ length: totalPages }, (_, idx) => idx + 1).map(
                (pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    className={`search-page-btn ${
                      safePage === pageNum ? "active" : ""
                    }`}
                    aria-current={safePage === pageNum ? "page" : undefined}
                    onClick={() => handlePageChange(pageNum)}
                  >
                    {pageNum}
                  </button>
                )
              )}

              <button
                type="button"
                className="search-page-btn"
                disabled={safePage >= totalPages}
                onClick={() => handlePageChange(safePage + 1)}
              >
                다음
              </button>
            </nav>
          </>
        )}
      </div>
    </section>
  );
}
