import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ReviewFactory } from "../src/patterns/reviewFactory.js";
import {
  ReviewActivityLogger,
  Subject,
} from "../src/patterns/reviewObserver.js";
import {
  ReviewSorter,
  SORT_STRATEGIES,
  TRACK_SORT_STRATEGIES,
} from "../src/patterns/reviewSortStrategy.js";
import {
  nicknameValidationChain,
  reviewValidationChain,
} from "../src/patterns/reviewValidationChain.js";
import { formatReviewDateTime } from "../src/utils/formatDateTime.js";

const SAMPLE_TRACK = {
  id: "30948698",
  trackName: "  야생화  ",
  artistName: " 박효신 ",
  albumName: "야생화",
  artworkUrl: "",
  musicUrl: "https://www.melon.com/song/detail.htm?songId=30948698",
};

const SAMPLE_USER = {
  uid: "user-123",
  email: "tester@example.com",
  displayName: "",
};

describe("ReviewFactory 도메인 객체 생성 및 평점 계산 규칙", () => {
  it("유효한 입력으로 리뷰 객체 생성 시 공백 정규화 및 기본 커버·작성자명을 채운다", () => {
    const review = ReviewFactory.createTrackReview({
      track: SAMPLE_TRACK,
      user: SAMPLE_USER,
      profile: { displayName: "음악팬" },
      rating: "5",
      comment: "  명곡입니다.  ",
    });

    const data = review.toFirestoreData();
    assert.equal(data.trackId, "30948698");
    assert.equal(data.ownerId, "user-123");
    assert.equal(data.authorName, "음악팬");
    assert.equal(data.songTitle, "야생화");
    assert.equal(data.artist, "박효신");
    assert.equal(data.artworkUrl, "/img/featured_item_1.jpg");
    assert.equal(data.rating, 5);
    assert.equal(data.comment, "명곡입니다.");
  });

  it("프로필 닉네임이 없으면 이메일 아이디를 작성자명으로 사용한다", () => {
    const review = ReviewFactory.createTrackReview({
      track: SAMPLE_TRACK,
      user: SAMPLE_USER,
      profile: null,
      rating: 4,
      comment: "좋아요",
    });

    assert.equal(review.authorName, "tester");
  });

  it("비로그인, 음원 정보 누락, 별점 범위(1~5 정수) 위반, 빈 한줄평은 예외를 발생시킨다", () => {
    assert.throws(
      () =>
        ReviewFactory.createTrackReview({
          track: SAMPLE_TRACK,
          user: null,
          rating: 5,
          comment: "좋아요",
        }),
      /로그인/
    );

    assert.throws(
      () =>
        ReviewFactory.createTrackReview({
          track: { id: "" },
          user: SAMPLE_USER,
          rating: 5,
          comment: "좋아요",
        }),
      /음원 정보/
    );

    assert.throws(
      () =>
        ReviewFactory.createTrackReview({
          track: SAMPLE_TRACK,
          user: SAMPLE_USER,
          rating: 0,
          comment: "좋아요",
        }),
      /평점/
    );

    assert.throws(
      () =>
        ReviewFactory.createTrackReview({
          track: SAMPLE_TRACK,
          user: SAMPLE_USER,
          rating: 3.5,
          comment: "좋아요",
        }),
      /평점/
    );

    assert.throws(
      () =>
        ReviewFactory.createTrackReview({
          track: SAMPLE_TRACK,
          user: SAMPLE_USER,
          rating: 5,
          comment: "   ",
        }),
      /한줄평/
    );
  });

  it("리뷰가 0건일 때 NaN 없이 평균 0점·리뷰 0개로 초기화하고, 소수 첫째 자리로 반올림한다", () => {
    const emptySummary = ReviewFactory.createRatingSummary([]);
    assert.equal(emptySummary.averageRating, 0);
    assert.equal(emptySummary.reviewCount, 0);

    const summary = ReviewFactory.createRatingSummary([
      { rating: 5 },
      { rating: 4 },
      { rating: 4 },
      { rating: 99 }, // 유효 범위(1~5) 밖 데이터 무시 확인
    ]);
    assert.equal(summary.averageRating, 4.3);
    assert.equal(summary.reviewCount, 3);
  });
});

describe("Chain of Responsibility 리뷰·닉네임 입력 검증 체인", () => {
  it("리뷰 작성 6단계 검증(로그인·중복·별점·공백·200자·금지어)을 순서대로 차단한다", () => {
    assert.equal(
      reviewValidationChain.handle({
        user: null,
        hasUserReviewed: false,
        rating: 5,
        comment: "좋아요",
      }).valid,
      false
    );

    const dupResult = reviewValidationChain.handle({
      user: SAMPLE_USER,
      hasUserReviewed: true,
      rating: 5,
      comment: "좋아요",
    });
    assert.equal(dupResult.valid, false);
    assert.match(dupResult.message, /중복/);

    const ratingResult = reviewValidationChain.handle({
      user: SAMPLE_USER,
      hasUserReviewed: false,
      rating: 6,
      comment: "좋아요",
    });
    assert.equal(ratingResult.valid, false);
    assert.match(ratingResult.message, /별점/);

    const emptyResult = reviewValidationChain.handle({
      user: SAMPLE_USER,
      hasUserReviewed: false,
      rating: 5,
      comment: "   ",
    });
    assert.equal(emptyResult.valid, false);
    assert.match(emptyResult.message, /한줄평을 입력/);

    const longResult = reviewValidationChain.handle({
      user: SAMPLE_USER,
      hasUserReviewed: false,
      rating: 5,
      comment: "가".repeat(201),
    });
    assert.equal(longResult.valid, false);
    assert.match(longResult.message, /200자/);

    const profanityResult = reviewValidationChain.handle({
      user: SAMPLE_USER,
      hasUserReviewed: false,
      rating: 5,
      comment: "노래 fuck 별로",
    });
    assert.equal(profanityResult.valid, false);
    assert.match(profanityResult.message, /부적절한 표현/);

    const okResult = reviewValidationChain.handle({
      user: SAMPLE_USER,
      hasUserReviewed: false,
      rating: 5,
      comment: "가사와 멜로디가 잘 어울립니다.",
    });
    assert.deepEqual(okResult, { valid: true, message: "" });
  });

  it("동일 핸들러를 재조합한 닉네임 검증 체인이 길이(2~20자)와 금지어를 검사한다", () => {
    assert.equal(
      nicknameValidationChain.handle({ user: SAMPLE_USER, nickname: "아" }).valid,
      false
    );
    assert.equal(
      nicknameValidationChain.handle({
        user: SAMPLE_USER,
        nickname: "가".repeat(21),
      }).valid,
      false
    );
    assert.equal(
      nicknameValidationChain.handle({
        user: SAMPLE_USER,
        nickname: "shitUser",
      }).valid,
      false
    );
    assert.equal(
      nicknameValidationChain.handle({
        user: SAMPLE_USER,
        nickname: "인디음악좋아",
      }).valid,
      true
    );
  });
});

describe("Strategy 정렬 규칙 및 Observer 이벤트·날짜 포맷", () => {
  it("리뷰 정렬 전략 교체 시 원본 배열을 변경하지 않고 기준별로 정렬한다", () => {
    const reviews = [
      { id: "1", songTitle: "다라", rating: 3, createdAt: { seconds: 100 } },
      { id: "2", songTitle: "가나", rating: 5, createdAt: { seconds: 300 } },
      { id: "3", songTitle: "마바", rating: 1, createdAt: { seconds: 200 } },
    ];
    const snapshot = [...reviews];

    const sorter = new ReviewSorter(SORT_STRATEGIES.latest);
    assert.deepEqual(
      sorter.execute(reviews).map((r) => r.id),
      ["2", "3", "1"]
    );

    sorter.setStrategy(SORT_STRATEGIES.highRating);
    assert.deepEqual(
      sorter.execute(reviews).map((r) => r.id),
      ["2", "1", "3"]
    );

    sorter.setStrategy(SORT_STRATEGIES.title);
    assert.deepEqual(
      sorter.execute(reviews).map((r) => r.id),
      ["2", "1", "3"]
    );

    assert.deepEqual(reviews, snapshot);
  });

  it("트랙 별점 낮은순 정렬 시 미평가 곡(0점·리뷰 0개)을 실제 낮은 별점 곡 뒤로 배치한다", () => {
    const tracks = [
      { id: "unrated", trackName: "미평가곡", averageRating: 0, reviewCount: 0 },
      { id: "high", trackName: "고평점곡", averageRating: 4.8, reviewCount: 5 },
      { id: "low", trackName: "저평점곡", averageRating: 1.5, reviewCount: 2 },
    ];

    const sorter = new ReviewSorter(TRACK_SORT_STRATEGIES.lowRating);
    assert.deepEqual(
      sorter.execute(tracks).map((t) => t.id),
      ["low", "high", "unrated"]
    );
  });

  it("Observer 구독·해제와 활동 로그 메시지 및 날짜 포맷이 정상 동작한다", () => {
    const subject = new Subject();
    const logs = [];
    const logger = new ReviewActivityLogger((msg) => logs.push(msg));

    const unsubscribe = subject.subscribe(logger);
    subject.notify({
      type: "REVIEW_CREATED",
      payload: { authorName: "이은온", songTitle: "개화", rating: 5 },
    });
    unsubscribe();
    subject.notify({
      type: "REVIEW_DELETED",
      payload: { songTitle: "개화" },
    });

    assert.equal(logs.length, 1);
    assert.match(logs[0], /\[등록\] 이은온님이 "개화" \(★5\) 평가/);

    assert.equal(formatReviewDateTime(null), "방금 전");
    const fixedDate = new Date(2026, 11, 15, 9, 5);
    assert.equal(
      formatReviewDateTime({ toDate: () => fixedDate }),
      "2026.12.15 09:05"
    );
  });
});
