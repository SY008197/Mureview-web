/**
 * [Chain of Responsibility Pattern]
 *
 * 개별 검증 규칙(인증, 중복 작성, 별점 범위, 필수 입력, 글자 수, 비속어 필터)을
 * 독립된 Handler 객체로 분리하고 체인으로 연결합니다.
 * 동일한 Handler 부품들을 조합·파라미터만 달리해
 *  1) 리뷰 작성 검증 체인 (reviewValidationChain)
 *  2) 마이페이지 닉네임 변경 검증 체인 (nicknameValidationChain)
 * 두 곳에서 재사용합니다.
 */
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

// 1. 로그인 상태 확인 핸들러
export class AuthValidationHandler extends ValidationHandler {
  constructor(actionLabel = "리뷰를 작성") {
    super();
    this.actionLabel = actionLabel;
  }

  handle(payload) {
    if (!payload || !payload.user || !payload.user.uid) {
      return {
        valid: false,
        message: `로그인 후 ${this.actionLabel}할 수 있습니다.`,
      };
    }
    return super.handle(payload);
  }
}

// 2. 동일 곡 중복 작성 여부 확인 핸들러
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

// 3. 별점 범위 확인 핸들러 (1 ~ 5점 정수)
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

// 4. 필수 텍스트(공백/빈 값) 확인 핸들러 (범용 필드 재사용 지원)
export class EmptyCommentValidationHandler extends ValidationHandler {
  constructor(fieldKey = "comment", emptyMessage = "한줄평을 입력해주세요.") {
    super();
    this.fieldKey = fieldKey;
    this.emptyMessage = emptyMessage;
  }

  handle(payload) {
    const rawValue = payload?.[this.fieldKey];
    const text = typeof rawValue === "string" ? rawValue.trim() : "";
    if (!text) {
      return { valid: false, message: this.emptyMessage };
    }
    return super.handle(payload);
  }
}

// 5. 글자 수 범위 확인 핸들러 (범용 필드 재사용 지원)
export class LengthValidationHandler extends ValidationHandler {
  constructor(
    minLength = 2,
    maxLength = 200,
    { fieldKey = "comment", fieldLabel = "한줄평" } = {}
  ) {
    super();
    this.minLength = minLength;
    this.maxLength = maxLength;
    this.fieldKey = fieldKey;
    this.fieldLabel = fieldLabel;
  }

  handle(payload) {
    const text = String(payload?.[this.fieldKey] ?? "").trim();
    if (text.length < this.minLength) {
      return {
        valid: false,
        message: `${this.fieldLabel}은 최소 ${this.minLength}자 이상 입력해주세요.`,
      };
    }
    if (text.length > this.maxLength) {
      return {
        valid: false,
        message: `${this.fieldLabel}은 최대 ${this.maxLength}자까지 입력할 수 있습니다.`,
      };
    }
    return super.handle(payload);
  }
}

// 6. 금지어/비속어 포함 여부 확인 핸들러 (범용 필드 재사용 지원)
export class ProfanityValidationHandler extends ValidationHandler {
  constructor(
    bannedWords = ["시발", "씨발", "개새끼", "병신", "fuck", "shit"],
    { fieldKey = "comment", actionLabel = "리뷰를 등록" } = {}
  ) {
    super();
    this.bannedWords = bannedWords;
    this.fieldKey = fieldKey;
    this.actionLabel = actionLabel;
  }

  handle(payload) {
    const normalized = String(payload?.[this.fieldKey] ?? "").toLowerCase();
    const hasBannedWord = this.bannedWords.some((word) =>
      normalized.includes(word.toLowerCase())
    );
    if (hasBannedWord) {
      return {
        valid: false,
        message: `부적절한 표현이 포함되어 있어 ${this.actionLabel}할 수 없습니다.`,
      };
    }
    return super.handle(payload);
  }
}

// 체인 조립 1: 음원 리뷰 등록 검증 체인 (인증 -> 중복 -> 별점 -> 필수 입력 -> 2~200자 -> 비속어)
export function createReviewValidationChain() {
  const authHandler = new AuthValidationHandler("리뷰를 작성");
  const duplicateHandler = new DuplicateReviewValidationHandler();
  const ratingHandler = new RatingValidationHandler(1, 5);
  const emptyHandler = new EmptyCommentValidationHandler(
    "comment",
    "한줄평을 입력해주세요."
  );
  const lengthHandler = new LengthValidationHandler(2, 200, {
    fieldKey: "comment",
    fieldLabel: "한줄평",
  });
  const profanityHandler = new ProfanityValidationHandler(undefined, {
    fieldKey: "comment",
    actionLabel: "리뷰를 등록",
  });

  authHandler
    .setNext(duplicateHandler)
    .setNext(ratingHandler)
    .setNext(emptyHandler)
    .setNext(lengthHandler)
    .setNext(profanityHandler);

  return authHandler;
}

// 체인 조립 2: 마이페이지 닉네임 변경 검증 체인 (동일 핸들러 부품 재조합: 인증 -> 필수 입력 -> 2~20자 -> 비속어)
export function createNicknameValidationChain() {
  const authHandler = new AuthValidationHandler("닉네임을 변경");
  const emptyHandler = new EmptyCommentValidationHandler(
    "nickname",
    "사용할 닉네임을 입력해주세요."
  );
  const lengthHandler = new LengthValidationHandler(2, 20, {
    fieldKey: "nickname",
    fieldLabel: "닉네임",
  });
  const profanityHandler = new ProfanityValidationHandler(undefined, {
    fieldKey: "nickname",
    actionLabel: "닉네임을 변경",
  });

  authHandler
    .setNext(emptyHandler)
    .setNext(lengthHandler)
    .setNext(profanityHandler);

  return authHandler;
}

export const reviewValidationChain = createReviewValidationChain();
export const nicknameValidationChain = createNicknameValidationChain();