import { useState } from "react";

const MUSIC_TABS = [
  {
    key: "all",
    label: "전체",
    description: "장르 구분 없이 둘러볼 수 있는 전체 추천 음악 탭입니다.",
  },
  {
    key: "kpop",
    label: "K-POP · 댄스",
    description: "국내 인기 팝과 리듬감 있는 댄스 곡을 모아 보여줄 탭입니다.",
  },
  {
    key: "ballad",
    label: "발라드",
    description: "차분한 보컬과 감성적인 멜로디 중심의 발라드 추천 탭입니다.",
  },
  {
    key: "rnb-hiphop",
    label: "R&B · 힙합",
    description: "그루브 있는 R&B와 힙합 트랙을 추천할 탭입니다.",
  },
  {
    key: "indie-rock",
    label: "인디 · 록",
    description: "개성 있는 인디 음악과 밴드 사운드를 모아볼 탭입니다.",
  },
  {
    key: "pop",
    label: "해외 POP",
    description: "글로벌 인기 팝과 숨은 명곡을 소개할 탭입니다.",
  },
  {
    key: "ost",
    label: "OST",
    description: "드라마·영화 사운드트랙 추천 곡이 표시될 탭입니다.",
  },
];

const PLACEHOLDER_SLOTS = [1, 2, 3, 4];

export default function RecommendPage() {
  const [activeMusicTab, setActiveMusicTab] = useState(MUSIC_TABS[0].key);

  const currentTab =
    MUSIC_TABS.find((tab) => tab.key === activeMusicTab) || MUSIC_TABS[0];

  return (
    <section className="recommend-section">
      <div className="container">
        <div className="settings-header">
          <div>
            <span className="settings-eyebrow">Recommend</span>
            <h2>추천 음악</h2>
          </div>
        </div>

        {/* 음악 장르/카테고리 탭 목록 */}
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

        {/* 선택된 음악 탭 영역 (기능 연결 전 플레이스홀더) */}
        <div className="settings-card recommend-panel" role="tabpanel">
          <div className="recommend-panel-header">
            <div>
              <h3>{currentTab.label} 추천</h3>
              <p className="recommend-panel-desc">{currentTab.description}</p>
            </div>
            <span className="recommend-coming-badge">기능 준비 중</span>
          </div>

          <div className="recommend-placeholder-grid">
            {PLACEHOLDER_SLOTS.map((slotNum) => (
              <div className="recommend-placeholder-card" key={slotNum}>
                <div className="recommend-placeholder-cover" aria-hidden="true">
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
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
