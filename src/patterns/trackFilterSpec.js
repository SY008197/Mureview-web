/**
 * [Composite + Specification Pattern]
 *
 * 개별 음원 검색 필터 조건(연도, 장르, 앨범명, 최소 평점)을 독립적인 Specification 객체로 캡슐화하고,
 * Composite 구조(AndSpecification, OrSpecification, NotSpecification)로 조합하여
 * 복잡한 다중 필터링 로직을 if/else 중첩 없이 유연하게 처리합니다.
 */

// 1. Component (추상 명세 인터페이스)
export class TrackSpecification {
  isSatisfiedBy(_track) {
    throw new Error("하위 Specification 클래스는 isSatisfiedBy(track) 메서드를 구현해야 합니다.");
  }

  and(other) {
    return new AndSpecification(this, other);
  }

  or(other) {
    return new OrSpecification(this, other);
  }

  not() {
    return new NotSpecification(this);
  }
}

// 2. Composite 노드: AND / OR / NOT 조합
export class AndSpecification extends TrackSpecification {
  constructor(left, right) {
    super();
    this.left = left;
    this.right = right;
  }

  isSatisfiedBy(track) {
    return this.left.isSatisfiedBy(track) && this.right.isSatisfiedBy(track);
  }
}

export class OrSpecification extends TrackSpecification {
  constructor(left, right) {
    super();
    this.left = left;
    this.right = right;
  }

  isSatisfiedBy(track) {
    return this.left.isSatisfiedBy(track) || this.right.isSatisfiedBy(track);
  }
}

export class NotSpecification extends TrackSpecification {
  constructor(spec) {
    super();
    this.spec = spec;
  }

  isSatisfiedBy(track) {
    return !this.spec.isSatisfiedBy(track);
  }
}

// 3. Leaf 노드: 조건이 없을 때 모든 트랙을 통과시키는 기본 명세
export class AllTracksSpecification extends TrackSpecification {
  isSatisfiedBy() {
    return true;
  }
}

function normalizeYearBound(value) {
  if (value === null || value === undefined || String(value).trim() === "") {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.trunc(numeric) : null;
}

// 4. Leaf 노드: 발매 연도 범위 필터
export class ReleaseYearSpecification extends TrackSpecification {
  constructor(minYear = null, maxYear = null) {
    super();
    this.minYear = normalizeYearBound(minYear);
    this.maxYear = normalizeYearBound(maxYear);
  }

  isSatisfiedBy(track) {
    if (this.minYear === null && this.maxYear === null) {
      return true;
    }

    const year = Number(track?.releaseYear);
    if (!Number.isInteger(year) || year <= 0) {
      return false;
    }

    if (this.minYear !== null && year < this.minYear) {
      return false;
    }
    if (this.maxYear !== null && year > this.maxYear) {
      return false;
    }
    return true;
  }
}

// 5. Leaf 노드: 장르 필터 (복합 장르 문자열 포함 일치 지원, 예: "발라드, 국내드라마")
export class GenreSpecification extends TrackSpecification {
  constructor(genre) {
    super();
    this.genre = String(genre || "").trim().toLowerCase();
  }

  isSatisfiedBy(track) {
    if (!this.genre) return true;
    const trackGenre = String(track?.genre || "").toLowerCase();
    return trackGenre.includes(this.genre);
  }
}

// 6. Leaf 노드: 앨범 타이틀 키워드 필터
export class AlbumTitleSpecification extends TrackSpecification {
  constructor(albumKeyword) {
    super();
    this.albumKeyword = String(albumKeyword || "").trim().toLowerCase();
  }

  isSatisfiedBy(track) {
    if (!this.albumKeyword) return true;
    const albumName = String(track?.albumName || "").toLowerCase();
    return albumName.includes(this.albumKeyword);
  }
}

// 7. Leaf 노드: 최소 평균 평점 필터
export class MinRatingSpecification extends TrackSpecification {
  constructor(minRating) {
    super();
    const numeric = Number(minRating);
    this.minRating = Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
  }

  isSatisfiedBy(track) {
    if (this.minRating <= 0) return true;
    const avg = Number(track?.averageRating || 0);
    const count = Number(track?.reviewCount || 0);
    return count > 0 && avg >= this.minRating;
  }
}

// 8. Leaf 노드: 곡 제목 키워드 필터 (OrSpecification + NotSpecification 조합으로 Inst/리믹스 제외 등에 활용)
export class TrackTitleKeywordSpecification extends TrackSpecification {
  constructor(keyword, { matchWholeToken = false } = {}) {
    super();
    this.keyword = String(keyword || "").trim().toLowerCase();
    this.matchWholeToken = Boolean(matchWholeToken);
    if (this.keyword && this.matchWholeToken) {
      const escaped = this.keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      this._tokenRegex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
    } else {
      this._tokenRegex = null;
    }
  }

  isSatisfiedBy(track) {
    if (!this.keyword) return false;
    const title = String(track?.trackName || "");
    if (this._tokenRegex) {
      return this._tokenRegex.test(title);
    }
    return title.toLowerCase().includes(this.keyword);
  }
}