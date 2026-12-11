class ValidationHandler {
  constructor() {
    this.nextHandler = null;
  }

  setNext(handler) {
    this.nextHandler = handler;
    return handler;
  }

  handle(payload) {
    if (this.nextHandler) {
      return this.nextHandler.handle(payload);
    }
    return { valid: true, message: "" };
  }
}

// 로그인 상태 확인
export class AuthValidationHandler extends ValidationHandler {
  handle(payload) {
    if (!payload || !payload.user) {
      return { valid: false, message: "로그인 후 리뷰를 작성할 수 있습니다." };
    }
    return super.handle(payload);
  }
}

// 동일 곡 중복 작성 여부 확인
export class DuplicateReviewValidationHandler extends ValidationHandler {
  handle(payload) {
    if (payload?.hasUserReviewed) {
      return {
        valid: false,
        message: "이미 이 곡에 리뷰를 작성하셨습니다. 중복 작성은 불가능합니다.",
      };
    }
    return super.handle(payload);
  }
}

// 별점 범위 확인 (1 ~ 5점 정수)
export class RatingValidationHandler extends ValidationHandler {
  constructor(min = 1, max = 5) {
    super();
    this.min = min;
    this.max = max;
  }

  handle(payload) {
    const rawRating = payload?.rating;
    const rating =
      rawRating === null || rawRating === undefined || rawRating === ""
        ? Number.NaN
        : Number(rawRating);
    if (!Number.isInteger(rating) || rating < this.min || rating > this.max) {
      return {
        valid: false,
        message: `별점은 ${this.min}점에서 ${this.max}점 사이의 정수로 선택해주세요.`,
      };
    }
    return super.handle(payload);
  }
}

// 공백/빈 코멘트 확인
export class EmptyCommentValidationHandler extends ValidationHandler {
  handle(payload) {
    const comment =
      typeof payload?.comment === "string" ? payload.comment.trim() : "";
    if (!comment) {
      return { valid: false, message: "한줄평을 입력해주세요." };
    }
    return super.handle(payload);
  }
}

// 글자 수 제한 확인 (최소 1자 ~ 최대 200자)
export class LengthValidationHandler extends ValidationHandler {
  constructor(minLength = 1, maxLength = 200) {
    super();
    this.minLength = minLength;
    this.maxLength = maxLength;
  }

  handle(payload) {
    const comment = String(payload?.comment ?? "").trim();
    if (comment.length < this.minLength) {
      return {
        valid: false,
        message: `한줄평은 최소 ${this.minLength}자 이상 입력해주세요.`,
      };
    }
    if (comment.length > this.maxLength) {
      return {
        valid: false,
        message: `한줄평은 최대 ${this.maxLength}자까지 입력할 수 있습니다.`,
      };
    }
    return super.handle(payload);
  }
}

// 금지어/비속어 포함 여부 확인
export class ProfanityValidationHandler extends ValidationHandler {
  constructor(bannedWords = ["시발", "씨발", "개새끼", "병신", "fuck", "shit"]) {
    super();
    this.bannedWords = bannedWords;
  }

  handle(payload) {
    const normalized = String(payload?.comment ?? "").toLowerCase();
    const hasBannedWord = this.bannedWords.some((word) =>
      normalized.includes(word.toLowerCase())
    );
    if (hasBannedWord) {
      return {
        valid: false,
        message: "부적절한 표현이 포함되어 있어 리뷰를 등록할 수 없습니다.",
      };
    }
    return super.handle(payload);
  }
}

// 기본 검증 체인 조립 함수
export function createReviewValidationChain() {
  const authHandler = new AuthValidationHandler();
  const duplicateHandler = new DuplicateReviewValidationHandler();
  const ratingHandler = new RatingValidationHandler(1, 5);
  const emptyHandler = new EmptyCommentValidationHandler();
  const lengthHandler = new LengthValidationHandler(2, 200);
  const profanityHandler = new ProfanityValidationHandler();

  authHandler
    .setNext(duplicateHandler)
    .setNext(ratingHandler)
    .setNext(emptyHandler)
    .setNext(lengthHandler)
    .setNext(profanityHandler);

  return authHandler;
}

export const reviewValidationChain = createReviewValidationChain();