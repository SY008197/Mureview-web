import { useEffect, useMemo, useState, useSyncExternalStore, useRef } from "react";
import { authService } from "./services/authService";
import { accountSettingsManager } from "./services/accountSettingsManager";
import { musicReviewFacade } from "./patterns/musicReviewFacade";
import { reviewSubject, ReviewActivityLogger } from "./patterns/reviewObserver";
import SettingsPage from "./pages/settingsPage";
import TrackDetailPage from "./pages/TrackDetailPage";
import RecommendPage from "./pages/RecommendPage";
import ReviewsPage from "./pages/ReviewsPage";
import LoginPage from "./pages/LoginPage";
import TrackReviewModal from "./components/TrackReviewModal";
import SearchFilterPanel from "./components/SearchFilterPanel";
import { formatReviewDateTime } from "./utils/formatDateTime";
import {
  ReviewSorter,
  SORT_STRATEGIES,
  TRACK_SORT_STRATEGIES,
} from "./patterns/reviewSortStrategy";
import { SearchStateContext } from "./patterns/searchState";
import "./App.css";

const SEARCH_RESULTS_PER_PAGE = 15;

const INITIAL_SEARCH_FILTERS = {
  yearFrom: "",
  yearTo: "",
  genre: "",
  album: "",
  minRating: 0,
  excludeVariants: false,
};

// Firebase 로그인/회원가입 에러 코드별 사용자 안내 메시지
const AUTH_ERROR_MESSAGES = {
  "auth/invalid-email": "올바른 이메일 형식으로 입력해주세요. (예: name@example.com)",
  "auth/missing-email": "이메일을 입력해주세요.",
  "auth/missing-password": "비밀번호를 입력해주세요.",
  "auth/too-many-requests": "요청이 너무 많습니다. 잠시 후 다시 시도해주세요.",
  "auth/network-request-failed": "네트워크 연결을 확인한 뒤 다시 시도해주세요.",
  "auth/operation-not-allowed": "현재 이메일 로그인 기능이 비활성화되어 있습니다.",
  "auth/invalid-credential": "이메일 또는 비밀번호가 올바르지 않습니다.",
  "auth/invalid-login-credentials": "이메일 또는 비밀번호가 올바르지 않습니다.",
  "auth/user-not-found": "가입되지 않은 이메일입니다.",
  "auth/wrong-password": "비밀번호가 일치하지 않습니다.",
  "auth/user-disabled": "비활성화된 계정입니다. 관리자에게 문의해주세요.",
  "auth/email-already-in-use": "이미 사용 중인 이메일입니다. 로그인을 시도해주세요.",
  "auth/weak-password": "비밀번호는 6자 이상으로 설정해주세요.",
  "auth/password-does-not-meet-requirements": "비밀번호 보안 조건을 충족하지 않습니다.",
};

function getAuthErrorMessage(error, fallbackMessage) {
  if (error && error.code && AUTH_ERROR_MESSAGES[error.code]) {
    return AUTH_ERROR_MESSAGES[error.code];
  }
  return fallbackMessage;
}

function formatRatingScore(score) {
  const numeric = Number(score || 0);
  return Number.isInteger(numeric) ? `${numeric}` : numeric.toFixed(1);
}

function clampStarCount(rating) {
  return Math.min(5, Math.max(0, Math.round(Number(rating) || 0)));
}

function handleArtworkFallback(e) {
  e.currentTarget.onerror = null;
  e.currentTarget.src = "/img/featured_item_1.jpg";
}

function getLogStorageKey(uid) {
  return `mureview_activity_logs_${uid}`;
}

function loadActivityLogs(uid) {
  if (!uid) return [];
  try {
    const saved = localStorage.getItem(getLogStorageKey(uid));
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveActivityLogs(uid, logs) {
  if (!uid) return;
  try {
    localStorage.setItem(getLogStorageKey(uid), JSON.stringify(logs));
  } catch {
    // 브라우저 저장소 용량 초과 등 예외 무시
  }
}

function getInitialTheme() {
  try {
    return localStorage.getItem("mureview_theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

// Mureview 메인 애플리케이션 컴포넌트 (MusicReviewFacade의 클라이언트)
export default function App() {
  const [user, setUser] = useState(null);
  const [activeView, setActiveView] = useState("home");
  const [lastMainView, setLastMainView] = useState("home");

  const profile = useSyncExternalStore(
    accountSettingsManager.subscribe,
    accountSettingsManager.getSnapshot
  );

  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [authReturnView, setAuthReturnView] = useState("home");
  const authReturnViewRef = useRef("home");

  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  // 검색 상태 관리 (State 패턴: 구체 상태 클래스 결합 없이 SearchStateContext에 전이 위임)
  const [searchContext] = useState(() => new SearchStateContext());
  const searchState = useSyncExternalStore(
    searchContext.subscribe,
    searchContext.getSnapshot
  );
  const [selectedTrack, setSelectedTrack] = useState(null);
  const [detailTrack, setDetailTrack] = useState(null);
  const [currentSearchPage, setCurrentSearchPage] = useState(1);
  const [searchSortType, setSearchSortType] = useState("default");

  // 상세 검색 필터 상태 (Builder + Composite Specification + Caching Proxy)
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [searchFilters, setSearchFilters] = useState(INITIAL_SEARCH_FILTERS);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false);
  const [metadataError, setMetadataError] = useState("");
  const metadataLoadedBatchRef = useRef("");
  const searchRequestIdRef = useRef(0);

  // 옵저버 패턴 알림 및 활동 로그 상태
  const [toastMessage, setToastMessage] = useState("");
  const [activityLogs, setActivityLogs] = useState([]);

  // 다크 모드 / 라이트 모드 상태 관리
const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("mureview_theme", theme);
    } catch {
      // 브라우저 저장소 접근 예외 무시
    }
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = setTimeout(() => {
      setToastMessage("");
    }, 4000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const userRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    const unsubscribe = authService.subscribeAuth((currentUser) => {
      setUser(currentUser);
      accountSettingsManager.syncUser(currentUser);
      setErrorMsg("");

      if (currentUser) {
        setActivityLogs(loadActivityLogs(currentUser.uid));
        setActiveView((prev) =>
          prev === "login" ? authReturnViewRef.current : prev
        );
      } else {
        setActiveView((prev) => (prev === "settings" ? "home" : prev));
        setActivityLogs([]); // 화면 상태만 비우고 localStorage는 유지
      }
    });

    return () => unsubscribe();
  }, []);

  // 옵저버 패턴 구독 등록 및 해제
  useEffect(() => {
    const toastObserver = {
      update(event) {
        if (event.type === "REVIEW_CREATED") {
          setToastMessage(`"${event.payload.songTitle}" 평가가 등록되었습니다.`);
        } else if (event.type === "REVIEW_DELETED") {
          setToastMessage("선택한 리뷰가 삭제되었습니다.");
        }
      },
    };

    const loggerObserver = new ReviewActivityLogger((logText) => {
      setActivityLogs((prev) => {
        const next = [logText, ...prev].slice(0, 20);
        if (userRef.current?.uid) {
          saveActivityLogs(userRef.current.uid, next);
        }
        return next;
      });
    });

    const unsubToast = reviewSubject.subscribe(toastObserver);
    const unsubLogger = reviewSubject.subscribe(loggerObserver);

    return () => {
      unsubToast();
      unsubLogger();
    };
  }, []);

  const handleChangeView = (nextView) => {
    setErrorMsg("");
    if (nextView === "home" || nextView === "recommend" || nextView === "reviews") {
      setLastMainView(nextView);
    }
    setActiveView(nextView);
  };

  const handleToggleLoginPage = () => {
    setErrorMsg("");
    setSelectedTrack(null);
    if (activeView === "login") {
      setActiveView(authReturnView);
      return;
    }
    const targetReturnView =
      activeView === "trackDetail" && detailTrack ? "trackDetail" : lastMainView;
    authReturnViewRef.current = targetReturnView;
    setAuthReturnView(targetReturnView);
    setActiveView("login");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectTopTab = (tabKey) => {
    setErrorMsg("");
    setDetailTrack(null);
    const nextView = activeView === tabKey ? "home" : tabKey;
    setLastMainView(nextView);
    setActiveView(nextView);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Mureview 로고 클릭 시 검색 결과와 팝업을 초기화하고 홈 화면으로 이동
  const handleGoHome = () => {
    searchRequestIdRef.current += 1;
    setErrorMsg("");
    setLastMainView("home");
    setActiveView("home");
    setSearchTerm("");
    setSearchResults([]);
    // 검색 상태를 초기 대기 상태로 전이 위임(State 패턴)
    searchContext.reset();
    setSelectedTrack(null);
    setDetailTrack(null);
    setCurrentSearchPage(1);
    setSearchSortType("default");
    setIsFilterOpen(false);
    setSearchFilters(INITIAL_SEARCH_FILTERS);
    setIsLoadingMetadata(false);
    setMetadataError("");
    metadataLoadedBatchRef.current = "";
  };

  // 음원 정보 보기 버튼 클릭 시 자체 음원 상세 페이지로 이동
  const handleOpenTrackDetail = (track) => {
    setErrorMsg("");
    setDetailTrack(track);
    setActiveView("trackDetail");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // 최근 등록된 노래 평가 카드의 앨범 클릭 시 음원 상세 페이지로 이동
  const handleOpenReviewTrackDetail = (reviewItem) => {
    if (!reviewItem || !reviewItem.trackId) return;
    handleOpenTrackDetail({
      id: reviewItem.trackId,
      trackName: reviewItem.songTitle || "",
      artistName: reviewItem.artist || "",
      albumName: reviewItem.albumName || "",
      artworkUrl: reviewItem.artworkUrl || "/img/featured_item_1.jpg",
      musicUrl: reviewItem.musicUrl || "",
    });
  };

  const handleLogin = async (emailInput, passwordInput) => {
    setErrorMsg("");
    try {
      await authService.login(emailInput, passwordInput);
    } catch (err) {
      throw new Error(
        getAuthErrorMessage(err, "로그인에 실패했습니다. 다시 시도해주세요.")
      );
    }
  };

  const handleSignUp = async (emailInput, passwordInput) => {
    setErrorMsg("");
    try {
      await authService.signUp(emailInput, passwordInput, "");
    } catch (err) {
      throw new Error(
        getAuthErrorMessage(err, "회원가입에 실패했습니다. 다시 시도해주세요.")
      );
    }
  };

  // Facade를 통해 초기 전체 리뷰 목록 조회
  useEffect(() => {
    let isCancelled = false;

    musicReviewFacade
      .getAllReviews()
      .then((data) => {
        if (!isCancelled) {
          setReviews(data);
        }
      })
      .catch((err) => {
        if (!isCancelled) {
          setErrorMsg("리뷰 목록을 불러오지 못했습니다: " + err.message);
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  // 상세 필터 오픈 또는 최신순 정렬 시 현재 검색 결과의 발매일·장르를 Caching Proxy로 지연 조회
  const loadSearchResultsMetadata = async (
    tracksToEnrich,
    {
      requestId = searchRequestIdRef.current,
      force = false,
    } = {}
  ) => {
    if (!Array.isArray(tracksToEnrich) || tracksToEnrich.length === 0) {
      return;
    }

    const batchKey = tracksToEnrich.map((t) => t.id).join(",");
    if (!force && metadataLoadedBatchRef.current === batchKey) {
      return;
    }

    try {
      setIsLoadingMetadata(true);
      setMetadataError("");
      const enriched = await musicReviewFacade.enrichTracksWithMetadata(tracksToEnrich);
      if (searchRequestIdRef.current !== requestId) {
        return;
      }
      metadataLoadedBatchRef.current = batchKey;
      setSearchResults(enriched);
    } catch (err) {
      if (searchRequestIdRef.current !== requestId) {
        return;
      }
      setMetadataError(
        err.message || "연도·장르 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요."
      );
    } finally {
      if (searchRequestIdRef.current === requestId) {
        setIsLoadingMetadata(false);
      }
    }
  };

  // Facade를 통해 멜론 검색(최대 30곡) + 곡별 평점(미등록 곡 0점 초기화) 조회
  const handleSearch = async (e) => {
    e.preventDefault();
    const query = searchTerm.trim();
    if (!query || !searchState.canSubmit()) return;

    const requestId = searchRequestIdRef.current + 1;
    searchRequestIdRef.current = requestId;

    try {
      searchContext.startSearch(query);
      setIsLoadingMetadata(false);
      setMetadataError("");
      setCurrentSearchPage(1);
      setSearchSortType("default");
      setSearchFilters(INITIAL_SEARCH_FILTERS);
      metadataLoadedBatchRef.current = "";

      const results = await musicReviewFacade.searchTracksWithRatings(
        query,
        reviews
      );
      if (searchRequestIdRef.current !== requestId) {
        return;
      }

      setSearchResults(results);
      searchContext.completeSearch(results);

      // 상세 필터 패널이 이미 열려 있는 상태에서 재검색한 경우 메타데이터 자동 갱신
      if (isFilterOpen && results.length > 0) {
        loadSearchResultsMetadata(results, { requestId });
      }
    } catch (err) {
      if (searchRequestIdRef.current !== requestId) {
        return;
      }
      searchContext.failSearch(err.message);
      setSearchResults([]);
    }
  };

  const handleToggleFilterPanel = () => {
    const nextOpen = !isFilterOpen;
    setIsFilterOpen(nextOpen);
    if (nextOpen && searchResults.length > 0) {
      loadSearchResultsMetadata(searchResults);
    }
  };

  const handleChangeFilter = (field, value) => {
    setCurrentSearchPage(1);
    setSearchFilters((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleResetFilters = () => {
    setCurrentSearchPage(1);
    setSearchFilters(INITIAL_SEARCH_FILTERS);
  };

  const handleSearchSortChange = (nextSortType) => {
    setSearchSortType(nextSortType);
    setCurrentSearchPage(1);
    // 최신순(발매일 기준) 선택 시 발매일 메타데이터가 아직 없으면 자동 조회
    if (nextSortType === "latest" && searchResults.length > 0) {
      loadSearchResultsMetadata(searchResults);
    }
  };

  // 리뷰 등록/삭제 시 검색 결과 카드의 평점도 즉시 동기화
  const searchResultsWithRatings = useMemo(
    () => musicReviewFacade.attachRatingsToTracks(searchResults, reviews),
    [searchResults, reviews]
  );

  // Builder + Composite Specification 패턴으로 상세 검색 필터 적용
  const filteredSearchResults = useMemo(
    () => musicReviewFacade.filterTracks(searchResultsWithRatings, searchFilters),
    [searchResultsWithRatings, searchFilters]
  );

  // Strategy 패턴으로 검색 결과 정렬 적용
  const sortedSearchResults = useMemo(() => {
    const strategy =
      TRACK_SORT_STRATEGIES[searchSortType] || TRACK_SORT_STRATEGIES.default;
    const sorter = new ReviewSorter(strategy);
    return sorter.execute(filteredSearchResults);
  }, [filteredSearchResults, searchSortType]);

  // 페이지당 15곡씩 분할 표시
  const totalSearchPages = Math.max(
    1,
    Math.ceil(sortedSearchResults.length / SEARCH_RESULTS_PER_PAGE)
  );
  const safeSearchPage = Math.min(currentSearchPage, totalSearchPages);
  const paginatedSearchResults = useMemo(() => {
    const startIndex = (safeSearchPage - 1) * SEARCH_RESULTS_PER_PAGE;
    return sortedSearchResults.slice(
      startIndex,
      startIndex + SEARCH_RESULTS_PER_PAGE
    );
  }, [sortedSearchResults, safeSearchPage]);

  const handlePageChange = (nextPage) => {
    const clamped = Math.max(1, Math.min(nextPage, totalSearchPages));
    setCurrentSearchPage(clamped);
  };

  // 선택된 곡의 팝업용 리뷰 요약 정보 계산
  const selectedTrackReviewSummary = useMemo(() => {
    if (!selectedTrack) {
      return {
        reviews: [],
        averageRating: 0,
        reviewCount: 0,
        hasUserReviewed: false,
      };
    }
    return musicReviewFacade.getTrackReviewSummary(
      selectedTrack.id,
      reviews,
      user
    );
  }, [selectedTrack, reviews, user]);

  // 음원 상세 페이지용 리뷰 요약 정보 계산
  const detailTrackReviewSummary = useMemo(() => {
    if (!detailTrack) {
      return {
        reviews: [],
        averageRating: 0,
        reviewCount: 0,
        hasUserReviewed: false,
      };
    }
    return musicReviewFacade.getTrackReviewSummary(
      detailTrack.id,
      reviews,
      user
    );
  }, [detailTrack, reviews, user]);

  const [sortType, setSortType] = useState("latest");
  const sortedReviews = useMemo(() => {
    const sorter = new ReviewSorter(SORT_STRATEGIES[sortType]);
    return sorter.execute(reviews);
  }, [reviews, sortType]);

  // Facade를 통해 곡별 리뷰 등록 + Observer 이벤트 발행
  const handleSubmitTrackReview = async ({ track, rating, comment }) => {
    setErrorMsg("");
    const updatedReviews = await musicReviewFacade.submitTrackReview({
      track,
      user,
      rating,
      comment,
    });
    setReviews(updatedReviews);

    const authorName =
      (profile && profile.displayName) ||
      (user && user.displayName) ||
      (user && user.email ? user.email.split("@")[0] : "사용자");

    reviewSubject.notifyReviewCreated({
      authorName,
      songTitle: track.trackName,
      rating: Number(rating),
    });
  };

  // Facade를 통해 리뷰 삭제 + Observer 이벤트 발행
  const handleDeleteReview = async (reviewId) => {
    try {
      setErrorMsg("");
      const targetReview = reviews.find((item) => item.id === reviewId);
      const updatedReviews = await musicReviewFacade.deleteReview(reviewId);
      setReviews(updatedReviews);

      reviewSubject.notifyReviewDeleted({
        id: reviewId,
        songTitle: targetReview ? targetReview.songTitle : "선택한",
      });
    } catch {
      setErrorMsg("삭제 권한이 없거나 요청이 거절되었습니다.");
    }
  };

  const handleClearLogs = () => {
    setActivityLogs([]);
    if (user?.uid) {
      localStorage.removeItem(getLogStorageKey(user.uid));
    }
  };

  const headerDisplayName =
    (profile && profile.displayName) || (user && user.email) || "";
  const subpageBackLabel =
    lastMainView === "reviews"
      ? "리뷰 탭으로 돌아가기"
      : lastMainView === "recommend"
      ? "추천 탭으로 돌아가기"
      : searchState.hasSearched()
      ? "검색 결과로 돌아가기"
      : "홈으로 돌아가기";
  const loginBackLabel =
    authReturnView === "trackDetail" && detailTrack
      ? "음원 정보로 돌아가기"
      : subpageBackLabel;

  return (
    <div>
      <header id="header">
        <div
          className="container"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div className="header-brand-nav">
            <h3
              style={{ margin: 0, cursor: "pointer" }}
              onClick={handleGoHome}
            >
              Mureview
            </h3>
            <nav
              className="header-nav-tabs"
              role="tablist"
              aria-label="상단 탭 메뉴"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeView === "recommend"}
                className={`header-nav-tab ${
                  activeView === "recommend" ? "active" : ""
                }`}
                onClick={() => handleSelectTopTab("recommend")}
              >
                recommend
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeView === "reviews"}
                className={`header-nav-tab ${
                  activeView === "reviews" ? "active" : ""
                }`}
                onClick={() => handleSelectTopTab("reviews")}
              >
                reviews
              </button>
            </nav>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {user ? (
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ marginRight: "4px" }}>
                  {headerDisplayName}님 환영합니다
                </span>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    handleChangeView(
                      activeView === "settings" ? lastMainView : "settings"
                    )
                  }
                >
                  {activeView === "settings" ? "이전으로" : "마이 페이지"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => authService.logout()}
                >
                  로그아웃
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={`btn ${activeView === "login" ? "btn-primary" : ""}`}
                onClick={handleToggleLoginPage}
              >
                {activeView === "login" ? "이전으로" : "로그인"}
              </button>
            )}
            <button
              type="button"
              className="btn theme-toggle-btn"
              onClick={handleToggleTheme}
              aria-label={theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환"}
              title={theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환"}
            >
              {theme === "dark" ? "☀️" : "🌙"}
            </button>
          </div>
        </div>
      </header>

      {errorMsg && (
        <div className="container" style={{ marginTop: "16px" }}>
          <div
            className="alert alert-danger"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              aria-label="알림 닫기"
              onClick={() => setErrorMsg("")}
              style={{
                background: "none",
                border: "none",
                fontSize: "18px",
                lineHeight: 1,
                cursor: "pointer",
                color: "inherit",
              }}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* 옵저버 패턴 알림 및 최근 활동 로그 */}
      {toastMessage && (
        <div className="container" style={{ marginTop: "12px" }}>
          <div
            className="alert alert-info"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>{toastMessage}</span>
            <button
              type="button"
              aria-label="알림 닫기"
              onClick={() => setToastMessage("")}
              style={{
                background: "none",
                border: "none",
                fontSize: "18px",
                lineHeight: 1,
                cursor: "pointer",
                color: "inherit",
              }}
            >
              &times;
            </button>
          </div>
        </div>
      )}

      {!user && activeView === "login" ? (
        <LoginPage
          backLabel={loginBackLabel}
          onBack={() => handleChangeView(authReturnView)}
          onLogin={handleLogin}
          onSignUp={handleSignUp}
        />
      ) : user && activeView === "settings" ? (
        <SettingsPage
          key={profile?.uid || user.uid}
          backLabel={subpageBackLabel}
          onBack={() => handleChangeView(lastMainView)}
          reviews={reviews}
          onDeleteReview={handleDeleteReview}
          activityLogs={activityLogs}
          onClearLogs={handleClearLogs}
        />
      ) : activeView === "trackDetail" && detailTrack ? (
        <TrackDetailPage
          key={detailTrack.id}
          track={detailTrack}
          user={user}
          trackReviews={detailTrackReviewSummary.reviews}
          averageRating={detailTrackReviewSummary.averageRating}
          reviewCount={detailTrackReviewSummary.reviewCount}
          backLabel={subpageBackLabel}
          onBack={() => handleChangeView(lastMainView)}
          onOpenReviewModal={(trackForModal) => setSelectedTrack(trackForModal)}
          onDeleteReview={handleDeleteReview}
        />
      ) : activeView === "recommend" ? (
        <RecommendPage />
      ) : activeView === "reviews" ? (
        <ReviewsPage
          reviews={reviews}
          loading={loading}
          user={user}
          onOpenTrackDetail={handleOpenReviewTrackDetail}
          onDeleteReview={handleDeleteReview}
        />
      ) : (
        <>
          <section className="music-search-section">
            <div className="container">
              <div className="music-search-header">
                <span>Music Search</span>
                <h2>노래 · 아티스트 검색</h2>
              </div>

              <form className="music-search-form" onSubmit={handleSearch}>
                <input
                  type="text"
                  className="music-search-input"
                  placeholder="노래 제목이나 아티스트명을 입력하세요"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                <button
                  type="submit"
                  className="music-search-button"
                  aria-label="검색"
                  disabled={!searchState.canSubmit()}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </button>
              </form>

              {searchState.getStatusMessage() && (
                <p
                  className={`music-search-status ${
                    searchState.isError() ? "error" : ""
                  }`}
                >
                  {searchState.getStatusMessage()}
                </p>
              )}

              {!searchState.isSearching() && searchResultsWithRatings.length > 0 && (
                <>
                  <SearchFilterPanel
                    isOpen={isFilterOpen}
                    onToggle={handleToggleFilterPanel}
                    filters={searchFilters}
                    onChangeFilter={handleChangeFilter}
                    onResetFilters={handleResetFilters}
                    onRetryMetadata={() =>
                      loadSearchResultsMetadata(searchResults, { force: true })
                    }
                    tracks={searchResultsWithRatings}
                    totalCount={searchResultsWithRatings.length}
                    filteredCount={sortedSearchResults.length}
                    currentPage={safeSearchPage}
                    totalPages={totalSearchPages}
                    isLoadingMetadata={isLoadingMetadata}
                    metadataError={metadataError}
                  />

                  <div
                    style={{
                      display: "flex",
                      gap: "8px",
                      justifyContent: "flex-end",
                      marginTop: "16px",
                      flexWrap: "wrap",
                    }}
                  >
                    {[
                      { key: "default", label: "기본순" },
                      { key: "latest", label: "최신순" },
                      { key: "highRating", label: "별점 높은순" },
                      { key: "lowRating", label: "별점 낮은순" },
                      { key: "title", label: "곡 제목순" },
                    ].map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        className={`btn ${
                          searchSortType === option.key
                            ? "btn-primary"
                            : "btn-default"
                        }`}
                        onClick={() => handleSearchSortChange(option.key)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>

                  {sortedSearchResults.length === 0 ? (
                    <p className="music-search-status">
                      선택한 상세 필터 조건에 맞는 곡이 없습니다. 필터 조건을 완화하거나 초기화해 보세요.
                    </p>
                  ) : (
                    <>
                      <div className="music-results-grid">
                        {paginatedSearchResults.map((track) => (
                          <div className="music-result-card" key={track.id}>
                            <img
                              className="music-result-cover"
                              src={track.artworkUrl || "/img/featured_item_1.jpg"}
                              alt={track.trackName}
                              referrerPolicy="no-referrer"
                              onError={handleArtworkFallback}
                            />
                            <div className="music-result-info">
                              <h4
                                className="music-result-title"
                                title={track.trackName}
                              >
                                {track.trackName}
                              </h4>
                              <p
                                className="music-result-artist"
                                title={track.artistName}
                              >
                                {track.artistName}
                              </p>
                              <p
                                className="music-result-album"
                                title={track.albumName}
                              >
                                {track.albumName}
                              </p>

                              {(track.releaseYear || track.genre) && (
                                <div className="music-result-meta-tags">
                                  {track.releaseYear && (
                                    <span className="music-meta-tag">
                                      {track.releaseYear}년
                                    </span>
                                  )}
                                  {track.genre && (
                                    <span
                                      className="music-meta-tag"
                                      title={track.genre}
                                    >
                                      {track.genre}
                                    </span>
                                  )}
                                </div>
                              )}

                              <div className="music-result-rating">
                                <span className="review-star-icon">★</span>
                                <span className="music-result-rating-score">
                                  {formatRatingScore(track.averageRating)}점
                                </span>
                                <span className="music-result-rating-count">
                                  ({track.reviewCount})
                                </span>
                              </div>

                              <div className="music-card-actions">
                                <button
                                  type="button"
                                  className="music-detail-btn"
                                  onClick={() => handleOpenTrackDetail(track)}
                                >
                                  음원 정보 보기
                                </button>
                                <button
                                  type="button"
                                  className="music-review-btn"
                                  onClick={() => setSelectedTrack(track)}
                                >
                                  <svg
                                    width="15"
                                    height="15"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M12 20h9" />
                                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                                  </svg>
                                  <span>리뷰 작성</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {totalSearchPages > 1 && (
                        <nav
                          className="search-pagination"
                          aria-label="검색 결과 페이지 이동"
                        >
                          <button
                            type="button"
                            className="search-page-btn"
                            disabled={safeSearchPage <= 1}
                            onClick={() => handlePageChange(safeSearchPage - 1)}
                          >
                            이전
                          </button>

                          {Array.from(
                            { length: totalSearchPages },
                            (_, idx) => idx + 1
                          ).map((pageNum) => (
                            <button
                              key={pageNum}
                              type="button"
                              className={`search-page-btn ${
                                safeSearchPage === pageNum ? "active" : ""
                              }`}
                              aria-current={
                                safeSearchPage === pageNum ? "page" : undefined
                              }
                              onClick={() => handlePageChange(pageNum)}
                            >
                              {pageNum}
                            </button>
                          ))}

                          <button
                            type="button"
                            className="search-page-btn"
                            disabled={safeSearchPage >= totalSearchPages}
                            onClick={() => handlePageChange(safeSearchPage + 1)}
                          >
                            다음
                          </button>
                        </nav>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </section>

          {/* 검색하지 않은 기본 홈 상태에서만 최근 등록된 노래 평가 표시 */}
          {searchState.shouldShowRecentReviews() && (
            <section className="featured-places" id="blog">
              <div className="container">
                <div className="section-heading">
                  <span>Song Reviews</span>
                  <h2>최근 등록된 노래 평가</h2>
                </div>

                {loading ? (
                  <p style={{ textAlign: "center" }}>
                    데이터를 불러오는 중입니다...
                  </p>
                ) : reviews.length === 0 ? (
                  <p style={{ textAlign: "center" }}>
                    아직 등록된 노래 평가가 없습니다. 원하는 곡을 검색해 첫 평가를
                    남겨보세요!
                  </p>
                ) : (
                <>
                  <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", marginBottom: "20px", flexWrap: "wrap" }}>
                    {[
                      { key: "latest", label: "최신순" },
                      { key: "highRating", label: "별점 높은순" },
                      { key: "lowRating", label: "별점 낮은순" },
                      { key: "title", label: "곡 제목순" },
                    ].map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        className={`btn ${sortType === option.key ? "btn-primary" : "btn-default"}`}
                        onClick={() => setSortType(option.key)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    {sortedReviews.slice(0, 6).map((item) => (
                      <div className="col-md-4 col-sm-6 col-xs-12" key={item.id}>
                        <div className="featured-item">
                          <div
                            className={`thumb ${item.trackId ? "recent-review-thumb-clickable" : ""}`}
                            role={item.trackId ? "button" : undefined}
                            tabIndex={item.trackId ? 0 : undefined}
                            title={item.trackId ? "음원 상세 정보 보기" : undefined}
                            onClick={
                              item.trackId
                                ? () => handleOpenReviewTrackDetail(item)
                                : undefined
                            }
                            onKeyDown={
                              item.trackId
                                ? (e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      e.preventDefault();
                                      handleOpenReviewTrackDetail(item);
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
                              <div className="recent-review-stars" aria-label={`별점 ${clampStarCount(item.rating)}점`}>
                                {Array.from({ length: clampStarCount(item.rating) }).map((_, idx) => (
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
                              className={item.trackId ? "recent-review-title-clickable" : undefined}
                              onClick={
                                item.trackId
                                  ? () => handleOpenReviewTrackDetail(item)
                                  : undefined
                              }
                            >
                              {item.songTitle}
                            </h4>
                            <span className="recent-review-artist">{item.artist}</span>
                            <span className="recent-review-author">작성자: {item.authorName}</span>
                            <span className="review-date">{formatReviewDateTime(item.createdAt)}</span>
                            <p className="recent-review-comment">{item.comment}</p>
                            {user && user.uid === item.ownerId && (
                              <div className="row">
                                <div className="col-md-12">
                                  <div className="text-button">
                                    <a
                                      href="#delete"
                                      onClick={(e) => {
                                        e.preventDefault();
                                        handleDeleteReview(item.id);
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
                    ))}
                  </div>
                </>
                )}
              </div>
            </section>
          )}
        </>
      )}

      {selectedTrack && (
        <TrackReviewModal
          key={selectedTrack.id}
          track={selectedTrack}
          user={user}
          trackReviews={selectedTrackReviewSummary.reviews}
          averageRating={selectedTrackReviewSummary.averageRating}
          reviewCount={selectedTrackReviewSummary.reviewCount}
          hasUserReviewed={selectedTrackReviewSummary.hasUserReviewed}
          onClose={() => setSelectedTrack(null)}
          onSubmitReview={handleSubmitTrackReview}
          onDeleteReview={handleDeleteReview}
        />
      )}
    </div>
  );
}