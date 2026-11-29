function getTimeValue(createdAt) {
  if (!createdAt) return 0;
  if (typeof createdAt.toMillis === "function") return createdAt.toMillis();
  if (typeof createdAt.seconds === "number") return createdAt.seconds * 1000;
  return new Date(createdAt).getTime() || 0;
}

// 1. ConcreteStrategy 1: 최신순
export class LatestSortStrategy {
  sort(reviews) {
    return [...reviews].sort(
      (a, b) => getTimeValue(b.createdAt) - getTimeValue(a.createdAt)
    );
  }
}

// 2. ConcreteStrategy 2: 별점 높은순
export class HighRatingSortStrategy {
  sort(reviews) {
    return [...reviews].sort((a, b) => Number(b.rating) - Number(a.rating));
  }
}

// 3. ConcreteStrategy 3: 별점 낮은순
export class LowRatingSortStrategy {
  sort(reviews) {
    return [...reviews].sort((a, b) => Number(a.rating) - Number(b.rating));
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

// 5. Context: 주입된 전략(Strategy)에 따라 정렬을 위임 실행
export class ReviewSorter {
  constructor(strategy = new LatestSortStrategy()) {
    this.strategy = strategy;
  }

  setStrategy(strategy) {
    if (typeof strategy?.sort !== "function") {
      throw new Error("정렬 전략 객체는 sort(reviews) 메서드를 가져야 합니다.");
    }
    this.strategy = strategy;
  }

  execute(reviews) {
    return this.strategy.sort(reviews);
  }
}

// 선택 키와 전략 객체를 매핑해 if/else 분기 제거
export const SORT_STRATEGIES = {
  latest: new LatestSortStrategy(),
  highRating: new HighRatingSortStrategy(),
  lowRating: new LowRatingSortStrategy(),
  title: new TitleSortStrategy(),
};