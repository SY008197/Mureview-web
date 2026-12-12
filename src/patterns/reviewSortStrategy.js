function getTimeValue(createdAt) {
  if (!createdAt) return 0;
  if (typeof createdAt.toMillis === "function") return createdAt.toMillis();
  if (typeof createdAt.seconds === "number") return createdAt.seconds * 1000;
  return new Date(createdAt).getTime() || 0;
}

function getReleaseDateValue(track) {
  const dateStr = String(track?.releaseDate || "").trim();
  if (dateStr) {
    const digits = dateStr.replace(/\D/g, "");
    if (digits.length >= 8) {
      return Number(digits.slice(0, 8));
    }
    if (digits.length >= 6) {
      return Number(digits.slice(0, 6)) * 100;
    }
    if (digits.length >= 4) {
      return Number(digits.slice(0, 4)) * 10000;
    }
  }
  const year = Number(track?.releaseYear);
  if (Number.isInteger(year) && year > 0) {
    return year * 10000;
  }
  return 0;
}

// =========================================
// 리뷰 목록 정렬 전략 (홈 · 마이페이지 · 모달)
// =========================================

// 1. ConcreteStrategy 1: 최신순
export class LatestSortStrategy {
  sort(reviews) {
    return [...reviews].sort(
      (a, b) => getTimeValue(b.createdAt) - getTimeValue(a.createdAt)
    );
  }
}

// 2. ConcreteStrategy 2: 별점 높은순 (동점 시 최신순)
export class HighRatingSortStrategy {
  sort(reviews) {
    return [...reviews].sort((a, b) => {
      const diff = Number(b.rating || 0) - Number(a.rating || 0);
      if (diff !== 0) return diff;
      return getTimeValue(b.createdAt) - getTimeValue(a.createdAt);
    });
  }
}

// 3. ConcreteStrategy 3: 별점 낮은순 (동점 시 최신순)
export class LowRatingSortStrategy {
  sort(reviews) {
    return [...reviews].sort((a, b) => {
      const diff = Number(a.rating || 0) - Number(b.rating || 0);
      if (diff !== 0) return diff;
      return getTimeValue(b.createdAt) - getTimeValue(a.createdAt);
    });
  }
}

// 4. ConcreteStrategy 4: 곡 제목 가나다/알파벳순
export class TitleSortStrategy {
  sort(reviews) {
    return [...reviews].sort((a, b) =>
      String(a.songTitle || "").localeCompare(String(b.songTitle || ""), "ko")
    );
  }
}

// =========================================
// 검색 결과(트랙) 정렬 전략
// =========================================

export class DefaultTrackSortStrategy {
  sort(tracks) {
    return [...tracks];
  }
}

export class TrackLatestSortStrategy {
  sort(tracks) {
    return [...tracks].sort(
      (a, b) => getReleaseDateValue(b) - getReleaseDateValue(a)
    );
  }
}

export class TrackHighRatingSortStrategy {
  sort(tracks) {
    return [...tracks].sort((a, b) => {
      const diff = Number(b.averageRating || 0) - Number(a.averageRating || 0);
      if (diff !== 0) return diff;
      return Number(b.reviewCount || 0) - Number(a.reviewCount || 0);
    });
  }
}

export class TrackLowRatingSortStrategy {
  sort(tracks) {
    return [...tracks].sort((a, b) => {
      const aReviewed = Number(a.reviewCount || 0) > 0;
      const bReviewed = Number(b.reviewCount || 0) > 0;
      // 미평가 곡(0점, 리뷰 0개)이 실제 낮은 별점(1~2점) 곡보다 먼저 노출되지 않도록 후순위 배치
      if (aReviewed !== bReviewed) {
        return aReviewed ? -1 : 1;
      }

      const diff = Number(a.averageRating || 0) - Number(b.averageRating || 0);
      if (diff !== 0) return diff;
      return Number(b.reviewCount || 0) - Number(a.reviewCount || 0);
    });
  }
}

export class TrackTitleSortStrategy {
  sort(tracks) {
    return [...tracks].sort((a, b) =>
      String(a.trackName || "").localeCompare(String(b.trackName || ""), "ko")
    );
  }
}

// Context: 주입된 전략(Strategy)에 따라 정렬을 위임 실행
export class ReviewSorter {
  constructor(strategy = new LatestSortStrategy()) {
    this.strategy =
      typeof strategy?.sort === "function" ? strategy : new LatestSortStrategy();
  }

  setStrategy(strategy) {
    if (typeof strategy?.sort !== "function") {
      throw new Error("정렬 전략 객체는 sort(items) 메서드를 가져야 합니다.");
    }
    this.strategy = strategy;
  }

  execute(items) {
    if (!Array.isArray(items)) {
      return [];
    }
    return this.strategy.sort(items);
  }
}

// 선택 키와 전략 객체를 매핑해 if/else 분기 제거
export const SORT_STRATEGIES = {
  latest: new LatestSortStrategy(),
  highRating: new HighRatingSortStrategy(),
  lowRating: new LowRatingSortStrategy(),
  title: new TitleSortStrategy(),
};

export const TRACK_SORT_STRATEGIES = {
  default: new DefaultTrackSortStrategy(),
  latest: new TrackLatestSortStrategy(),
  highRating: new TrackHighRatingSortStrategy(),
  lowRating: new TrackLowRatingSortStrategy(),
  title: new TrackTitleSortStrategy(),
};