/**
 * [State Pattern]
 *
 * 검색 흐름(대기 -> 검색 중 -> 성공 / 결과 없음 / 오류)의 상태별 UI 동작 규칙과
 * 다음 상태로의 전이(Transition) 결정을 각 State 서브클래스 내부에 캡슐화합니다.
 * 클라이언트(App.jsx)는 구체 State 클래스를 직접 생성하거나 조건 분기하지 않고
 * SearchStateContext에 이벤트(startSearch, completeSearch, failSearch, reset)만 위임합니다.
 */
class SearchState {
  get name() {
    return "base";
  }

  isSearching() {
    return false;
  }

  hasSearched() {
    return false;
  }

  canSubmit() {
    return true;
  }

  shouldShowRecentReviews() {
    return false;
  }

  isError() {
    return false;
  }

  getStatusMessage() {
    return "";
  }

  // 상태 전이 규칙: 검색 시작 요청
  onSearchStart(query) {
    const trimmed = String(query || "").trim();
    if (!trimmed) {
      return this;
    }
    return new LoadingSearchState(trimmed);
  }

  // 상태 전이 규칙: Loading 상태가 아닐 때 뒤늦게 도착한 완료/오류 이벤트는 무시
  onSearchComplete(_results) {
    return this;
  }

  onSearchError(_errorMessage) {
    return this;
  }

  // 상태 전이 규칙: 초기 홈 상태로 복귀
  onReset() {
    return new IdleSearchState();
  }
}

// 1. 초기 대기 상태 (검색 전 / 홈 복귀 시)
export class IdleSearchState extends SearchState {
  get name() {
    return "idle";
  }

  shouldShowRecentReviews() {
    return true;
  }

  onReset() {
    return this;
  }
}

// 2. 검색 진행 중 상태
export class LoadingSearchState extends SearchState {
  constructor(query = "") {
    super();
    this.query = String(query || "").trim();
  }

  get name() {
    return "loading";
  }

  isSearching() {
    return true;
  }

  hasSearched() {
    return true;
  }

  canSubmit() {
    return false;
  }

  getStatusMessage() {
    return this.query
      ? `"${this.query}" 노래 정보를 검색하는 중입니다...`
      : "노래 정보를 검색하는 중입니다...";
  }

  // 이미 동일 검색어로 요청 중일 때는 중복 전이를 차단
  onSearchStart(query) {
    const trimmed = String(query || "").trim();
    if (!trimmed || trimmed === this.query) {
      return this;
    }
    return new LoadingSearchState(trimmed);
  }

  // 결과 유무를 상태 객체 스스로 판단해 Success 또는 Empty 상태로 전이
  onSearchComplete(results = []) {
    if (Array.isArray(results) && results.length > 0) {
      return new SuccessSearchState(this.query, results.length);
    }
    return new EmptySearchState(this.query);
  }

  onSearchError(errorMessage) {
    return new ErrorSearchState(errorMessage, this.query);
  }
}

// 3. 검색 성공 상태 (결과가 1건 이상 존재)
export class SuccessSearchState extends SearchState {
  constructor(query = "", resultCount = 0) {
    super();
    this.query = String(query || "").trim();
    this.resultCount = Number(resultCount) || 0;
  }

  get name() {
    return "success";
  }

  hasSearched() {
    return true;
  }
}

// 4. 검색 결과 없음 상태
export class EmptySearchState extends SearchState {
  constructor(query = "") {
    super();
    this.query = String(query || "").trim();
  }

  get name() {
    return "empty";
  }

  hasSearched() {
    return true;
  }

  getStatusMessage() {
    return this.query
      ? `"${this.query}"에 대한 검색 결과가 없습니다. 다른 제목이나 아티스트명으로 검색해 보세요.`
      : "검색 결과가 없습니다. 다른 제목이나 아티스트명으로 검색해 보세요.";
  }
}

// 5. 검색 오류 상태
export class ErrorSearchState extends SearchState {
  constructor(errorMessage = "", query = "") {
    super();
    this.errorMessage = errorMessage;
    this.query = String(query || "").trim();
  }

  get name() {
    return "error";
  }

  hasSearched() {
    return true;
  }

  isError() {
    return true;
  }

  getStatusMessage() {
    return this.errorMessage
      ? `노래 검색 중 오류가 발생했습니다: ${this.errorMessage}`
      : "노래 검색 중 오류가 발생했습니다.";
  }
}

// Context: 현재 상태 객체를 보유하고 이벤트 처리를 현재 State에 위임 (React useSyncExternalStore 연동 지원)
export class SearchStateContext {
  constructor(initialState = new IdleSearchState()) {
    this.state = initialState;
    this._listeners = new Set();

    this.subscribe = this.subscribe.bind(this);
    this.getSnapshot = this.getSnapshot.bind(this);
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  getSnapshot() {
    return this.state;
  }

  _notify() {
    this._listeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        console.error("SearchStateContext 리스너 실행 중 오류:", err);
      }
    });
  }

  setState(nextState) {
    if (!nextState || nextState === this.state) {
      return this.state;
    }
    this.state = nextState;
    this._notify();
    return this.state;
  }

  // 현재 State 객체에게 전이 결정을 위임하는 이벤트 메서드
  startSearch(query) {
    return this.setState(this.state.onSearchStart(query));
  }

  completeSearch(results) {
    return this.setState(this.state.onSearchComplete(results));
  }

  failSearch(message) {
    return this.setState(this.state.onSearchError(message));
  }

  reset() {
    return this.setState(this.state.onReset());
  }

  // 명시적 전이 헬퍼 (하위 호환 유지)
  toIdle() {
    return this.reset();
  }

  toLoading(query = "") {
    return this.setState(new LoadingSearchState(query));
  }

  toSuccess(query = "", count = 0) {
    return this.setState(new SuccessSearchState(query, count));
  }

  toEmpty(query = "") {
    return this.setState(new EmptySearchState(query));
  }

  toError(message, query = "") {
    return this.setState(new ErrorSearchState(message, query));
  }
}