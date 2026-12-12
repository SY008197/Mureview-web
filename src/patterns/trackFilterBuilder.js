import {
  AllTracksSpecification,
  AlbumTitleSpecification,
  GenreSpecification,
  MinRatingSpecification,
  ReleaseYearSpecification,
  TrackTitleKeywordSpecification,
} from "./trackFilterSpec.js";

/**
 * [Builder Pattern]
 * TrackFilterBuilder
 *
 * 연도 범위, 장르, 앨범 타이틀, 최소 평점 등 선택적 필터 조건들을
 * 체이닝 인터페이스로 조립해 하나의 복합 TrackSpecification 객체로 생성합니다.
 */
export class TrackFilterBuilder {
  constructor() {
    this._specs = [];
  }

  withYearRange(yearFrom, yearTo) {
    const parseValidYear = (raw) => {
      if (raw === null || raw === undefined || String(raw).trim() === "") {
        return null;
      }
      const numeric = Number(raw);
      return Number.isFinite(numeric) && numeric > 0 ? Math.trunc(numeric) : null;
    };

    let minYear = parseValidYear(yearFrom);
    let maxYear = parseValidYear(yearTo);

    if (minYear !== null || maxYear !== null) {
      // 시작 연도가 종료 연도보다 크게 입력된 경우 자동 보정
      if (minYear !== null && maxYear !== null && minYear > maxYear) {
        [minYear, maxYear] = [maxYear, minYear];
      }

      this._specs.push(new ReleaseYearSpecification(minYear, maxYear));
    }
    return this;
  }

  withGenre(genre) {
    const trimmed = String(genre || "").trim();
    if (trimmed) {
      this._specs.push(new GenreSpecification(trimmed));
    }
    return this;
  }

  withAlbum(albumKeyword) {
    const trimmed = String(albumKeyword || "").trim();
    if (trimmed) {
      this._specs.push(new AlbumTitleSpecification(trimmed));
    }
    return this;
  }

  withMinRating(minRating) {
    const numeric = Number(minRating);
    if (Number.isFinite(numeric) && numeric > 0) {
      this._specs.push(new MinRatingSpecification(numeric));
    }
    return this;
  }

  /**
   * OrSpecification으로 변형 음원 키워드(Inst / Instrumental / Remix / 리믹스) 합집합 명세를 만들고,
   * NotSpecification으로 반전해 기존 조건 트리에 결합합니다.
   */
  withoutVariants(exclude = true) {
    if (exclude) {
      const variantSpec = new TrackTitleKeywordSpecification("inst", {
        matchWholeToken: true,
      })
        .or(
          new TrackTitleKeywordSpecification("instrumental", {
            matchWholeToken: true,
          })
        )
        .or(
          new TrackTitleKeywordSpecification("remix", {
            matchWholeToken: true,
          })
        )
        .or(new TrackTitleKeywordSpecification("리믹스"));

      this._specs.push(variantSpec.not());
    }
    return this;
  }

  build() {
    if (this._specs.length === 0) {
      return new AllTracksSpecification();
    }
    return this._specs.reduce((combined, nextSpec) => combined.and(nextSpec));
  }

  /**
   * UI 필터 상태 객체로부터 복합 Specification을 즉시 생성하는 팩토리 헬퍼
   */
  static fromFilterState({
    yearFrom = "",
    yearTo = "",
    genre = "",
    album = "",
    minRating = 0,
    excludeVariants = false,
  } = {}) {
    return new TrackFilterBuilder()
      .withYearRange(yearFrom, yearTo)
      .withGenre(genre)
      .withAlbum(album)
      .withMinRating(minRating)
      .withoutVariants(Boolean(excludeVariants))
      .build();
  }
}