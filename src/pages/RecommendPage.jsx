import { useMemo, useState } from "react";
import { RECOMMENDED_TRACKS } from "../data/recommendedTracks";
import { musicReviewFacade } from "../patterns/musicReviewFacade";

const MUSIC_TABS = [
  {
    key: "all",
    label: "전체",
    description: "장르별로 엄선한 Mureview 전체 추천 음원 목록입니다.",
  },
  {
    key: "kpop",
    label: "K-POP · 댄스",
    description: "국내 인기 팝과 리듬감 있는 댄스 추천 곡입니다.",
  },
  {
    key: "ballad",
    label: "발라드",
    description: "차분한 보컬과 감성적인 멜로디 중심의 발라드 추천 곡입니다.",
  },
  {
    key: "rnb-hiphop",
    label: "R&B · 힙합",
    description: "그루브 있는 R&B와 힙합 추천 트랙입니다.",
  },
  {
    key: "indie-rock",
    label: "인디 · 록",
    description: "개성 있는 인디 음악과 밴드 사운드 추천 곡입니다.",
  },
  {
    key: "pop",
    label: "해외 POP",
    description: "글로벌 인기 팝과 명곡을 모은 추천 탭입니다.",
  },
  {
    key: "ost",
    label: "OST",
    description: "드라마·영화 사운드트랙 추천 곡이 표시될 탭입니다.",
  },
];

const PLACEHOLDER_SLOTS = [1, 2, 3, 4];

function formatRatingScore(score) {
  const numeric = Number(score || 0);
  return Number.isInteger(numeric) ? `${numeric}` : numeric.toFixed(1);
}

function handleArtworkFallback(e) {
  e.currentTarget.onerror = null;
  e.currentTarget.src = "/img/featured_item_1.jpg";
}

export default function RecommendPage({ reviews = [], onOpenTrackDetail }) {
  const [activeMusicTab, setActiveMusicTab] = useState(MUSIC_TABS[0].key);

  const currentTab =
    MUSIC_TABS.find((tab) => tab.key === activeMusicTab) || MUSIC_TABS[0];

  const tracksWithRatings = useMemo(
    () => musicReviewFacade.attachRatingsToTracks(RECOMMENDED_TRACKS, reviews),
    [reviews]
  );

  const tabTracks = useMemo(() => {
    if (currentTab.key === "all") {
      return tracksWithRatings;
    }
    return tracksWithRatings.filter(
      (track) => track.category === currentTab.key
    );
  }, [tracksWithRatings, currentTab.key]);

  return (
    <section className="recommend-section">
      <div className="container">
        <div className="settings-header">
          <div>
            <span className="settings-eyebrow">Recommend</span>
            <h2>추천 음악</h2>
          </div>
        </div>

        {/* 음악 장르/카테고리 탭 목록 (기존 프레임 유지) */}
        <div
          className="recommend-music-tabs"
          role="tablist"
          aria-label="추천 음악 카테고리 탭"
        >
          {MUSIC_TABS.map((tab) => {
            const isActive = tab.key === currentTab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`recommend-music-tab ${isActive ? "active" : ""}`}
                onClick={() => setActiveMusicTab(tab.key)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* 선택된 음악 탭 패널 프레임 (기존 틀 유지 + 슬롯에 음원 정보 표시) */}
        <div className="settings-card recommend-panel" role="tabpanel">
          <div className="recommend-panel-header">
            <div>
              <h3>{currentTab.label} 추천</h3>
              <p className="recommend-panel-desc">{currentTab.description}</p>
            </div>
            {tabTracks.length === 0 && (
              <span className="recommend-coming-badge">기능 준비 중</span>
            )}
          </div>

          <div className="recommend-placeholder-grid">
            {tabTracks.length === 0
              ? PLACEHOLDER_SLOTS.map((slotNum) => (
                  <div className="recommend-placeholder-card" key={slotNum}>
                    <div
                      className="recommend-placeholder-cover"
                      aria-hidden="true"
                    >
                      <svg
                        width="28"
                        height="28"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M9 18V5l12-2v13" />
                        <circle cx="6" cy="18" r="3" />
                        <circle cx="18" cy="16" r="3" />
                      </svg>
                    </div>
                    <div className="recommend-placeholder-body">
                      <span className="music-meta-tag">{currentTab.label}</span>
                      <h4>추천 트랙 #{slotNum}</h4>
                      <p>추천 기능이 추가되면 곡 정보가 표시됩니다.</p>
                    </div>
                  </div>
                ))
              : tabTracks.map((track) => {
                  const isClickable = Boolean(onOpenTrackDetail);

                  return (
                    <div
                      className={`recommend-track-card ${
                        isClickable ? "clickable" : ""
                      }`}
                      key={track.id}
                      role={isClickable ? "button" : undefined}
                      tabIndex={isClickable ? 0 : undefined}
                      title={isClickable ? "음원 상세 정보 보기" : undefined}
                      onClick={
                        isClickable ? () => onOpenTrackDetail(track) : undefined
                      }
                      onKeyDown={
                        isClickable
                          ? (e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                onOpenTrackDetail(track);
                              }
                            }
                          : undefined
                      }
                    >
                      <div className="recommend-track-thumb">
                        <img
                          src={track.artworkUrl || "/img/featured_item_1.jpg"}
                          alt={track.trackName}
                          referrerPolicy="no-referrer"
                          onError={handleArtworkFallback}
                        />
                        <div className="recommend-track-rating-badge">
                          <span className="review-star-icon">★</span>
                          <span>
                            {formatRatingScore(track.averageRating)}
                          </span>
                        </div>
                      </div>

                      <div className="recommend-placeholder-body recommend-track-body">
                        <div className="recommend-track-tags">
                          {track.genre && (
                            <span className="music-meta-tag" title={track.genre}>
                              {track.genre}
                            </span>
                          )}
                          {track.releaseYear && (
                            <span className="music-meta-tag">
                              {track.releaseYear}년
                            </span>
                          )}
                        </div>
                        <h4 title={track.trackName}>{track.trackName}</h4>
                        <span
                          className="recommend-track-artist"
                          title={track.artistName}
                        >
                          {track.artistName}
                        </span>
                        <div className="recommend-track-meta-box">
                          <span title={track.albumName}>
                            앨범 · {track.albumName || "정보 없음"}
                          </span>
                          <span>
                            발매 · {track.releaseDate || "정보 없음"} · 리뷰{" "}
                            {track.reviewCount}개
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
          </div>
        </div>
      </div>
    </section>
  );
}
