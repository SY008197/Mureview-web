import { useMemo } from "react";

const CURRENT_YEAR = new Date().getFullYear();

const RATING_OPTIONS = [
  { value: 0, label: "전체 평점" },
  { value: 1, label: "★ 1점 이상" },
  { value: 2, label: "★ 2점 이상" },
  { value: 3, label: "★ 3점 이상" },
  { value: 4, label: "★ 4점 이상" },
  { value: 4.5, label: "★ 4.5점 이상" },
];

/**
 * 검색 결과 상세 필터 패널 컴포넌트
 * - 연도 범위, 장르, 앨범 타이틀, 최소 평균 평점을 조합해 결과를 필터링합니다.
 * - 상세 필터를 열 때만 메타데이터(발매 연도·장르)를 지연 조회하도록 설계되어 있습니다.
 */
export default function SearchFilterPanel({
  isOpen,
  onToggle,
  filters,
  onChangeFilter,
  onResetFilters,
  onRetryMetadata,
  tracks = [],
  totalCount = 0,
  filteredCount = 0,
  currentPage = 1,
  totalPages = 1,
  isLoadingMetadata = false,
  metadataError = "",
}) {
  // 검색 결과에서 추출한 고유 장르 목록 (멜론 복합 장르 "발라드, 국내드라마"는 쉼표 기준 분리, "R&B/Soul"·"랩/힙합" 등 슬래시 장르명은 보존)
  const availableGenres = useMemo(() => {
    const genreSet = new Set();
    tracks.forEach((track) => {
      if (!track?.genre) return;
      track.genre
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .forEach((g) => genreSet.add(g));
    });
    return Array.from(genreSet).sort((a, b) => a.localeCompare(b, "ko"));
  }, [tracks]);

  // 검색 결과에서 추출한 발매 연도 목록 (최신순) 및 입력 스핀 범위
  const availableYears = useMemo(() => {
    const yearSet = new Set();
    tracks.forEach((track) => {
      if (Number.isInteger(track?.releaseYear)) {
        yearSet.add(track.releaseYear);
      }
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [tracks]);

  const minSelectableYear =
    availableYears.length > 0
      ? availableYears[availableYears.length - 1]
      : 1950;
  const maxSelectableYear =
    availableYears.length > 0
      ? availableYears[0]
      : CURRENT_YEAR;

  const isYearRangeInverted = useMemo(() => {
    const fromNum = Number(filters.yearFrom);
    const toNum = Number(filters.yearTo);
    return (
      String(filters.yearFrom || "").trim().length >= 4 &&
      String(filters.yearTo || "").trim().length >= 4 &&
      Number.isFinite(fromNum) &&
      Number.isFinite(toNum) &&
      fromNum > toNum
    );
  }, [filters.yearFrom, filters.yearTo]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (String(filters.yearFrom || "").trim() || String(filters.yearTo || "").trim()) {
      count += 1;
    }
    if (String(filters.genre || "").trim()) count += 1;
    if (String(filters.album || "").trim()) count += 1;
    if (Number(filters.minRating) > 0) count += 1;
    if (filters.excludeVariants) count += 1;
    return count;
  }, [filters]);

  return (
    <div className="search-filter-wrapper">
      <div className="search-filter-toolbar">
        <div className="search-filter-summary">
          검색 결과 <strong>{totalCount}곡</strong> 중{" "}
          <strong>{filteredCount}곡</strong> 표시
          {totalPages > 1 && (
            <span className="search-filter-page-info">
              {" "}({currentPage} / {totalPages} 페이지)
            </span>
          )}
        </div>
        <div className="search-filter-toolbar-actions">
          {activeFilterCount > 0 && (
            <button
              type="button"
              className="search-filter-reset-link"
              onClick={onResetFilters}
            >
              필터 초기화
            </button>
          )}
          <button
            type="button"
            className={`search-filter-toggle-btn ${isOpen ? "active" : ""}`}
            onClick={onToggle}
            aria-expanded={isOpen}
          >
            <span>상세 검색 필터</span>
            {activeFilterCount > 0 && (
              <span className="search-filter-badge">{activeFilterCount}</span>
            )}
            <span className="search-filter-chevron" aria-hidden="true">
              {isOpen ? "▲" : "▼"}
            </span>
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="search-filter-panel">
          {isLoadingMetadata && (
            <p className="search-filter-meta-status">
              곡별 발매 연도와 장르 정보를 불러오는 중입니다... (앨범·평점 필터는 바로 사용할 수 있습니다)
            </p>
          )}

          {metadataError && (
            <div
              className="search-filter-meta-status error"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              <span>{metadataError}</span>
              {onRetryMetadata && (
                <button
                  type="button"
                  className="btn btn-default btn-xs"
                  onClick={onRetryMetadata}
                >
                  다시 시도
                </button>
              )}
            </div>
          )}

          <div className="search-filter-grid">
            {/* 1. 발매 연도 범위 */}
            <div className="search-filter-field">
              <label htmlFor="filter-year-from">발매 연도</label>
              <div className="search-filter-year-row">
                <input
                  id="filter-year-from"
                  type="number"
                  min={minSelectableYear}
                  max={maxSelectableYear}
                  className="form-control search-filter-input"
                  placeholder={
                    availableYears.length > 0
                      ? `예: ${minSelectableYear}`
                      : "시작 연도"
                  }
                  value={filters.yearFrom}
                  onChange={(e) => onChangeFilter("yearFrom", e.target.value)}
                />
                <span className="search-filter-tilde">~</span>
                <input
                  id="filter-year-to"
                  type="number"
                  min={minSelectableYear}
                  max={maxSelectableYear}
                  className="form-control search-filter-input"
                  placeholder={
                    availableYears.length > 0
                      ? `예: ${maxSelectableYear}`
                      : "종료 연도"
                  }
                  value={filters.yearTo}
                  onChange={(e) => onChangeFilter("yearTo", e.target.value)}
                />
              </div>
              {isYearRangeInverted && (
                <span
                  style={{
                    fontSize: "11.5px",
                    color: "var(--danger)",
                    marginTop: "2px",
                  }}
                >
                  시작 연도가 종료 연도보다 큽니다.
                </span>
              )}
            </div>

            {/* 2. 장르 */}
            <div className="search-filter-field">
              <label htmlFor="filter-genre">장르</label>
              <select
                id="filter-genre"
                className="form-control search-filter-input"
                value={filters.genre}
                onChange={(e) => onChangeFilter("genre", e.target.value)}
                disabled={isLoadingMetadata && availableGenres.length === 0}
              >
                <option value="">전체 장르</option>
                {availableGenres.map((genre) => (
                  <option key={genre} value={genre}>
                    {genre}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. 앨범 타이틀 */}
            <div className="search-filter-field">
              <label htmlFor="filter-album">앨범 타이틀</label>
              <input
                id="filter-album"
                type="text"
                className="form-control search-filter-input"
                placeholder="앨범명 키워드 입력"
                value={filters.album}
                onChange={(e) => onChangeFilter("album", e.target.value)}
              />
            </div>

            {/* 4. 최소 평점 */}
            <div className="search-filter-field">
              <label htmlFor="filter-min-rating">최소 평균 평점</label>
              <select
                id="filter-min-rating"
                className="form-control search-filter-input"
                value={filters.minRating}
                onChange={(e) =>
                  onChangeFilter("minRating", Number(e.target.value))
                }
              >
                {RATING_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            style={{
              marginTop: "12px",
              paddingTop: "10px",
              borderTop: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
            }}
          >
            <label
              htmlFor="filter-exclude-variants"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                margin: 0,
                fontSize: "12.5px",
                color: "var(--text-secondary)",
                cursor: "pointer",
                userSelect: "none",
              }}
            >
              <input
                id="filter-exclude-variants"
                type="checkbox"
                checked={Boolean(filters.excludeVariants)}
                onChange={(e) =>
                  onChangeFilter("excludeVariants", e.target.checked)
                }
                style={{
                  margin: 0,
                  accentColor: "var(--accent)",
                  cursor: "pointer",
                }}
              />
              <span>Inst · Instrumental · 리믹스(Remix) 곡 제외</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}