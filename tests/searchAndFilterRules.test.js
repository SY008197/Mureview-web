import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SearchStateContext } from "../src/patterns/searchState.js";
import { TrackFilterBuilder } from "../src/patterns/trackFilterBuilder.js";
import { TrackMetadataProxy } from "../src/patterns/trackMetadataProxy.js";

const SAMPLE_TRACKS = [
  {
    id: "1",
    trackName: "야생화",
    artistName: "박효신",
    albumName: "야생화",
    releaseYear: 2014,
    genre: "발라드",
    averageRating: 4.8,
    reviewCount: 4,
  },
  {
    id: "2",
    trackName: "야생화 (Inst.)",
    artistName: "박효신",
    albumName: "야생화",
    releaseYear: 2014,
    genre: "발라드",
    averageRating: 4.0,
    reviewCount: 1,
  },
  {
    id: "3",
    trackName: "Instant Love",
    artistName: "샘플아티스트",
    albumName: "Summer Pop",
    releaseYear: 2021,
    genre: "POP, R&B",
    averageRating: 4.5,
    reviewCount: 2,
  },
  {
    id: "4",
    trackName: "너의 모든 순간",
    artistName: "성시경",
    albumName: "별에서 온 그대 OST",
    releaseYear: 2014,
    genre: "발라드, 국내드라마",
    averageRating: 0,
    reviewCount: 0,
  },
  {
    id: "5",
    trackName: "손오공 (Workout Remix)",
    artistName: "세븐틴",
    albumName: "FML",
    releaseYear: 2023,
    genre: "댄스",
    averageRating: 4.9,
    reviewCount: 6,
  },
];

describe("TrackFilterBuilder 및 Composite Specification 다중 필터 규칙", () => {
  it("모든 필터가 비어 있으면 전체 트랙을 그대로 통과시킨다", () => {
    const spec = TrackFilterBuilder.fromFilterState({});
    const filtered = SAMPLE_TRACKS.filter((t) => spec.isSatisfiedBy(t));
    assert.equal(filtered.length, SAMPLE_TRACKS.length);
  });

  it("시작 연도가 비어 있어도 0으로 오변환하지 않고 종료 연도 단독 필터가 동작하며, 1~3자리 입력은 무시한다", () => {
    const onlyEndYearSpec = TrackFilterBuilder.fromFilterState({
      yearFrom: "",
      yearTo: "2015",
    });
    assert.deepEqual(
      SAMPLE_TRACKS.filter((t) => onlyEndYearSpec.isSatisfiedBy(t)).map(
        (t) => t.id
      ),
      ["1", "2", "4"]
    );

    const typingYearSpec = TrackFilterBuilder.fromFilterState({
      yearFrom: "202",
      yearTo: "",
    });
    assert.equal(
      SAMPLE_TRACKS.filter((t) => typingYearSpec.isSatisfiedBy(t)).length,
      SAMPLE_TRACKS.length
    );
  });

  it("변형곡(Inst·Remix·리믹스) 제외 시 OR·NOT 조합으로 변형곡만 걸러내고 'Instant' 같은 일반 영단어는 보존한다", () => {
    const spec = TrackFilterBuilder.fromFilterState({
      excludeVariants: true,
    });
    const ids = SAMPLE_TRACKS.filter((t) => spec.isSatisfiedBy(t)).map(
      (t) => t.id
    );
    assert.deepEqual(ids, ["1", "3", "4"]);
  });

  it("연도·복합 장르·최소 별점·변형곡 제외 다중 AND 조건을 동시에 평가한다", () => {
    const spec = TrackFilterBuilder.fromFilterState({
      yearFrom: "2010",
      yearTo: "2020",
      genre: "발라드",
      minRating: 4.5,
      excludeVariants: true,
    });

    // id 1(2014, 발라드, 4.8)만 통과, id 2(Inst 제외), id 4(리뷰 0건 제외)
    const ids = SAMPLE_TRACKS.filter((t) => spec.isSatisfiedBy(t)).map(
      (t) => t.id
    );
    assert.deepEqual(ids, ["1"]);
  });
});

describe("SearchState 상태 전이 규칙", () => {
  it("idle -> loading -> success / empty / error -> idle 상태 전이와 UI 제어 플래그가 일치한다", () => {
    const ctx = new SearchStateContext();
    assert.equal(ctx.getSnapshot().name, "idle");
    assert.equal(ctx.getSnapshot().shouldShowRecentReviews(), true);

    // 공백 검색어는 상태 전이를 일으키지 않음
    ctx.startSearch("   ");
    assert.equal(ctx.getSnapshot().name, "idle");

    ctx.startSearch("아이유");
    assert.equal(ctx.getSnapshot().name, "loading");
    assert.equal(ctx.getSnapshot().canSubmit(), false);

    // 결과가 있으면 success, 빈 배열이면 empty로 상태 스스로 전이
    ctx.completeSearch([{ id: "1" }]);
    assert.equal(ctx.getSnapshot().name, "success");

    ctx.startSearch("없는노래검색어");
    ctx.completeSearch([]);
    assert.equal(ctx.getSnapshot().name, "empty");

    ctx.startSearch("서버오류");
    ctx.failSearch("500 Internal Error");
    assert.equal(ctx.getSnapshot().name, "error");
    assert.equal(ctx.getSnapshot().isError(), true);

    // loading 상태가 아닐 때 뒤늦게 도착한 완료 응답은 무시
    ctx.completeSearch([{ id: "late" }]);
    assert.equal(ctx.getSnapshot().name, "error");

    ctx.reset();
    assert.equal(ctx.getSnapshot().name, "idle");
  });
});

describe("TrackMetadataProxy 지연 조회 및 캐시·중복 요청 병합 규칙", () => {
  it("캐시에 없는 곡만 원격 조회하고 재호출 시 캐시를 재사용하며 상세 조회 시 기본 캐시도 동기화한다", async () => {
    let metadataCalls = 0;
    let detailCalls = 0;

    const fakeRemote = {
      async fetchMetadataByIds(ids) {
        metadataCalls += 1;
        const result = {};
        for (const id of ids) {
          result[id] = {
            releaseDate: "2020.03.13",
            releaseYear: 2020,
            genre: "인디음악, 록/메탈",
            artworkUrl: "https://example.com/cover.jpg",
          };
        }
        return result;
      },
      async fetchTrackDetail(id) {
        detailCalls += 1;
        return {
          id,
          releaseDate: "2022.05.02",
          releaseYear: 2022,
          genre: "발라드",
          artworkUrl: "https://example.com/detail.jpg",
          lyrics: "샘플 가사",
        };
      },
    };

    const proxy = new TrackMetadataProxy(fakeRemote);

    // 1차 조회: 원격 호출 1회 발생
    const first = await proxy.enrichTracks([{ id: "100", trackName: "곡A" }]);
    assert.equal(metadataCalls, 1);
    assert.equal(first[0].releaseYear, 2020);

    // 2차 동일 곡 조회: 캐시 적중으로 추가 원격 호출 없음
    await proxy.enrichTracks([{ id: "100", trackName: "곡A" }]);
    assert.equal(metadataCalls, 1);

    // 상세 페이지 동시 2회 요청: In-flight 병합으로 원격 호출 1회만 발생 + 기본 메타데이터 캐시 동기화
    const [d1, d2] = await Promise.all([
      proxy.getTrackDetail("200"),
      proxy.getTrackDetail("200"),
    ]);
    assert.equal(detailCalls, 1);
    assert.equal(d1.lyrics, "샘플 가사");
    assert.equal(d2.releaseYear, 2022);
    assert.equal(proxy.hasCached("200"), true);
  });
});
