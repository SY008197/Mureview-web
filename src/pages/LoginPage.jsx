import { useState } from "react";

export default function LoginPage({
  backLabel = "홈으로 돌아가기",
  onBack,
  onLogin,
  onSignUp,
}) {
  const [mode, setMode] = useState("login"); // "login" | "signup"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSignUp = mode === "signup";

  const handleSwitchMode = (nextMode) => {
    setMode(nextMode);
    setFormError("");
    setPassword("");
    setConfirmPassword("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFormError("이메일을 입력해주세요.");
      return;
    }
    if (!password) {
      setFormError("비밀번호를 입력해주세요.");
      return;
    }

    if (isSignUp) {
      if (password.length < 6) {
        setFormError("비밀번호는 6자 이상으로 설정해주세요.");
        return;
      }
      if (password !== confirmPassword) {
        setFormError("비밀번호와 비밀번호 확인이 일치하지 않습니다.");
        return;
      }
    }

    try {
      setIsSubmitting(true);
      if (isSignUp) {
        await onSignUp(trimmedEmail, password);
      } else {
        await onLogin(trimmedEmail, password);
      }
    } catch (err) {
      setFormError(
        err.message ||
          (isSignUp
            ? "회원가입에 실패했습니다. 다시 시도해주세요."
            : "로그인에 실패했습니다. 다시 시도해주세요.")
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="login-section">
      <div className="container">
        <div className="login-card-wrap">
          <div className="settings-header login-page-header">
            <div>
              <span className="settings-eyebrow">Account</span>
              <h2>{isSignUp ? "회원가입" : "로그인"}</h2>
            </div>
            {onBack && (
              <button type="button" className="btn btn-default" onClick={onBack}>
                {backLabel}
              </button>
            )}
          </div>

          <div className="settings-card login-card">
            <div className="login-mode-tabs" role="tablist" aria-label="인증 방식 선택">
              <button
                type="button"
                role="tab"
                aria-selected={!isSignUp}
                className={`login-mode-tab ${!isSignUp ? "active" : ""}`}
                onClick={() => handleSwitchMode("login")}
                disabled={isSubmitting}
              >
                로그인
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isSignUp}
                className={`login-mode-tab ${isSignUp ? "active" : ""}`}
                onClick={() => handleSwitchMode("signup")}
                disabled={isSubmitting}
              >
                회원가입
              </button>
            </div>

            <p className="settings-description">
              {isSignUp
                ? "이메일과 비밀번호를 입력해 새 Mureview 계정을 만듭니다."
                : "가입한 이메일과 비밀번호로 로그인해 노래 평가를 남겨보세요."}
            </p>

            <form onSubmit={handleSubmit}>
              <div className="settings-form-group">
                <label htmlFor="login-email">이메일</label>
                <input
                  id="login-email"
                  type="email"
                  className="form-control"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  autoFocus
                  disabled={isSubmitting}
                />
              </div>

              <div className="settings-form-group">
                <label htmlFor="login-password">
                  {isSignUp ? "비밀번호 (6자 이상)" : "비밀번호"}
                </label>
                <input
                  id="login-password"
                  type="password"
                  className="form-control"
                  placeholder={
                    isSignUp ? "6자 이상 비밀번호 입력" : "비밀번호 입력"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isSignUp ? "new-password" : "current-password"}
                  disabled={isSubmitting}
                />
              </div>

              {isSignUp && (
                <div className="settings-form-group">
                  <label htmlFor="login-confirm-password">비밀번호 확인</label>
                  <input
                    id="login-confirm-password"
                    type="password"
                    className="form-control"
                    placeholder="비밀번호 다시 입력"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    disabled={isSubmitting}
                  />
                </div>
              )}

              {formError && (
                <div className="alert alert-danger settings-feedback">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary settings-submit-btn login-submit-btn"
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? isSignUp
                    ? "가입 처리 중..."
                    : "로그인 중..."
                  : isSignUp
                  ? "회원가입"
                  : "로그인"}
              </button>
            </form>

            <div className="login-switch-row">
              <span>
                {isSignUp
                  ? "이미 계정이 있으신가요?"
                  : "아직 계정이 없으신가요?"}
              </span>
              <button
                type="button"
                className="login-switch-link"
                onClick={() => handleSwitchMode(isSignUp ? "login" : "signup")}
                disabled={isSubmitting}
              >
                {isSignUp ? "로그인하기" : "회원가입하기"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
