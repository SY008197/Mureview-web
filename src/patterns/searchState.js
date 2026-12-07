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
}

// 초기 대기 상태 (검색 전 / 홈 복귀 시)
export class IdleSearchState extends SearchState {
  get name() {
    return "idle";
  }

  shouldShowRecentReviews() {
    return true;
  }
}

// 검색 진행 중 상태
export class LoadingSearchState extends SearchState {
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
    return "노래 정보를 검색하는 중입니다...";
  }
}

// 검색 성공 상태 (결과가 1건 이상 존재)
export class SuccessSearchState extends SearchState {
  get name() {
    return "success";
  }

  hasSearched() {
    return true;
  }
}

// 검색 결과 없음 상태
export class EmptySearchState extends SearchState {
  get name() {
    return "empty";
  }

  hasSearched() {
    return true;
  }

  getStatusMessage() {
    return "검색 결과가 없습니다. 다른 제목이나 아티스트명으로 검색해 보세요.";
  }
}

// 검색 오류 상태
export class ErrorSearchState extends SearchState {
  constructor(errorMessage = "") {
    super();
    this.errorMessage = errorMessage;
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

// 상태 전이를 돕는 Context
export class SearchStateContext {
  constructor(initialState = new IdleSearchState()) {
    this.state = initialState;
  }

  setState(nextState) {
    this.state = nextState;
    return this.state;
  }

  toIdle() {
    return this.setState(new IdleSearchState());
  }

  toLoading() {
    return this.setState(new LoadingSearchState());
  }

  toSuccess() {
    return this.setState(new SuccessSearchState());
  }

  toEmpty() {
    return this.setState(new EmptySearchState());
  }

  toError(message) {
    return this.setState(new ErrorSearchState(message));
  }
}