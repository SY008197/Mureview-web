# Mureview

2026학년도 2학기 초급프로젝트 Term Project — **React + Firebase 기반 노래 평가 웹 서비스**

사용자가 원하는 음원을 검색해 곡별 상세 정보와 가사·크레딧·앨범 소개를 확인하고, 별점(1~5점)과 한줄평을 남기며 다른 사용자의 평가를 다양한 기준으로 정렬·필터링할 수 있는 웹 서비스입니다. *(음원 검색·상세 정보·리뷰 공유에 초점을 맞춘 서비스이며, 사이트 내 직접 음원 재생 기능은 제공하지 않습니다.)*

- **배포 주소 (JCloud)**: http://113.198.66.75:21184/
- **시연 영상**: https://youtu.be/ioW9djXUu6I
- **팀원**: 장상영(202312800), 이은온(202312775)

---

## 1. 주요 기능

- **회원 인증 및 전용 로그인 페이지 (`LoginPage.jsx`)**: Firebase Authentication 기반 이메일·비밀번호 회원가입, 로그인, 로그아웃 및 로그인 상태 유지
- **상단 네비게이션 확장 (`recommend` · `reviews`)**:
  - **개발자 추천 페이지 (`RecommendPage.jsx`)**: 추천 28곡 큐레이션 및 곡별 실시간 평점 결합 표시
  - **전체 최근 리뷰 페이지 (`reviews`)**: 전체 사용자 리뷰를 페이지당 15개씩 페이지네이션 조회
- **음원 검색 · 복합 상세 필터 · 페이지네이션**:
  - `server.js` Melon 단일 프록시(1차 자동완성 + 2차 HTML 보충, 최대 30곡) 및 페이지당 15곡 페이지네이션
  - 시작·종료 연도(4자리), 장르, 앨범명, 최소 별점, **변형곡(Inst·Instrumental·Remix·리믹스) 제외**까지 지원하는 `AND`·`OR`·`NOT` 복합 상세 필터 (`SearchFilterPanel.jsx`)
  - 검색 결과 정렬(기본순·최신순·별점 높은순·별점 낮은순·곡 제목순)
- **음원 상세 페이지 (`TrackDetailPage.jsx`)**: 곡별 상세 정보, 가사, 크레딧(작사·작곡·편곡), 앨범 소개, 곡별 평균 평점 조회 및 리뷰 모달 연동(홈 최근 평가 카드의 앨범 클릭 시 바로 이동)
- **노래 평가 CRUD (Cloud Firestore)**: 곡별 리뷰 등록(1인 1곡 1리뷰 중복 제한, 로그인·중복·별점 1-5·공백·1-200자 길이·금지어 6단계 순차 검증), 작성 일시(`YYYY.MM.DD HH:mm`) 표시(`src/utils/formatDateTime.js`), 본인 작성 리뷰 삭제
- **마이 페이지 (`settingsPage.jsx`)**: 닉네임 변경, 현재 비밀번호 재인증 후 비밀번호 변경, 나의 리뷰 모아보기(정렬·작성 일시 표시), 계정별(`uid`) `localStorage` 기반 리뷰 활동 로그 유지 및 비우기
- **UI/UX**: 모던 다크/라이트 테마 전환 및 저장(`mureview_theme`), 리뷰 등록·삭제 시 실시간 알림 배너 및 활동 로그 자동 갱신

---

## 2. 기술 스택 및 시스템 구성

- **Frontend**: React 19, JavaScript, Vite 8
- **Backend / BaaS**: Firebase Authentication, Cloud Firestore (`asia-northeast3`)
- **Search & Metadata Proxy**: Node.js (`server.js`, Port `4000`)
  - 엔드포인트: `GET /api/search`, `GET /api/tracks/metadata`, `GET /api/tracks/detail`
  - 클라이언트·서버 2단 캐싱(서버 24시간 LRU 캐시, 동시 요청 6건·60ms 간격 제어, 동일 ID 중복 요청 병합)
- **Lint / Test**: Oxlint (`npm run lint`), Node.js 내장 테스트 러너 (`node --test`, 핵심 규칙 테스트 15개)
- **Deploy / CI**: JCloud (Ubuntu + Nginx 리버스 프록시 + PM2), GitHub Actions (`.github/workflows/deploy.yml` — `lint → test → build` 통과 후 `main` 자동 배포)

---

## 3. 설치 및 로컬 실행 방법

### ① 저장소 클론 및 패키지 설치
```bash
git clone https://github.com/SY008197/Mureview-web.git
cd Mureview-web
npm install
```

### ② 환경변수(`.env`) 설정
프로젝트 루트의 `.env.example` 파일을 복사해 `.env` 파일을 만들고, Firebase 콘솔에서 발급받은 웹 앱 설정값을 입력합니다.

```env
VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
```

### ③ 로컬 실행 (터미널 2개 사용)
음원 검색 프록시 서버와 Vite 개발 서버를 함께 실행합니다.

```bash
# 터미널 1: 음원 검색 프록시 서버 실행 (http://127.0.0.1:4000)
node server.js

# 터미널 2: React 개발 서버 실행 (http://localhost:5173)
npm run dev
```

### ④ 린트 · 테스트 · 빌드 · CI 검증 명령
로컬 확인 및 GitHub Actions(`테스트 및 빌드 검증`) 단계에서 사용하는 검증 명령입니다.

```bash
# 코드 문법(Lint) 검사
npm run lint

# 핵심 규칙 자동화 테스트 (Node.js 내장 테스트 15개: tests/reviewRules.test.js, tests/searchAndFilterRules.test.js)
npm test

# 프로덕션 빌드 (dist/ 생성)
npm run build
```

---

## 4. Firebase 설정 및 데이터 구조

- **인증 방식**: Firebase Authentication (이메일/비밀번호)
- **데이터베이스**: Cloud Firestore (`asia-northeast3` 서울 리전)
  - `reviews` 컬렉션: `ownerId` (작성자 UID), `authorName`, `trackId`, `songTitle`, `artist`, `artworkUrl`, `rating` (1~5), `comment`, `createdAt`, `updatedAt`
- **접근 권한 (Security Rules)**:
  - 읽기(`read`): 리뷰 목록 조회 허용 (`allow read: if true;`)
  - 생성(`create`): 로그인 사용자(`request.auth != null`)이며 `ownerId == request.auth.uid` 및 평점 1~5 범위일 때만 허용
  - 수정·삭제(`update`, `delete`): 작성자 본인(`resource.data.ownerId == request.auth.uid`)만 허용

---

## 5. 적용된 디자인 패턴 (10종)

| 패턴명 | 역할 및 적용 기능 | 주요 파일 |
| :--- | :--- | :--- |
| **Singleton** | 사용자 프로필·계정 설정 전역 단일 인스턴스 관리 | `src/services/accountSettingsManager.js` |
| **Facade** | 음원 검색·메타데이터 보강·필터링·평점 계산·중복 검사·DB 저장/삭제 통합 창구 | `src/patterns/musicReviewFacade.js` |
| **Factory** | 리뷰(`TrackReview`)와 곡별 평점 요약(`TrackRatingSummary`) 객체 생성 캡슐화 | `src/patterns/reviewFactory.js` |
| **Builder** | 상세 검색 필터 조건 객체 단계별 조립 | `src/patterns/trackFilterBuilder.js` |
| **Composite** | 연도·장르·앨범·최소 별점 등 다중 검색 필터 명세 조합 | `src/patterns/trackFilterSpec.js` |
| **Proxy** | 음원 메타데이터(발매일·장르 등) 지연 조회 및 캐싱 | `src/patterns/trackMetadataProxy.js` |
| **Observer** | 리뷰 등록·삭제 시 상단 알림 배너 및 마이페이지 활동 로그 자동 갱신 | `src/patterns/reviewObserver.js` |
| **Strategy** | 홈·검색 결과·마이페이지·리뷰 모달의 정렬 기준 동적 교체 | `src/patterns/reviewSortStrategy.js` |
| **Chain of Responsibility** | 로그인·중복 작성·별점(1-5)·공백·글자 수(1-200자)·금지어 6단계 순차 검증 | `src/patterns/reviewValidationChain.js` |
| **State** | 검색 전·로딩·성공·결과 없음·오류 5가지 검색 상태 통합 관리 | `src/patterns/searchState.js` |

---

## 6. 협업 및 GitHub 관리 규칙

- 기능 브랜치(`feat/...`) 작업 및 커밋 → `develop` PR 병합 → `main` PR 병합 시 GitHub Actions(`lint → test → build`) 통과 후 JCloud 자동 배포 → 추가하거나 수정한 내용 Discord로 보고
- `.env` 및 개인 비밀번호·서비스 계정 비밀키는 저장소에 커밋하지 않고 `.gitignore`로 제외합니다.