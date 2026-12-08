# Free Talk – 개인용 AI 영어 회화 튜터

Speak 같은 앱에서 아이디어를 얻은 **개인 연습용** 영어 프리토킹 튜터입니다.
AI 튜터와 음성으로 대화하면, 내가 말한 문장마다 교정과 더 자연스러운 표현을 바로 알려줍니다.

## 기능
- 🎤 **음성 대화**: 브라우저 음성 인식으로 말하고, 튜터 답변은 음성으로 들려줌 (속도 조절, 🐢 천천히 다시 듣기)
- ✍️ **문장별 실시간 피드백**: 문법 교정(바뀐 단어 표시), 한국어 설명, 원어민식 표현, 별점
- 🎙️ **따라 말하기**: 추천 표현을 직접 말해보고 일치도 확인
- 💡 **힌트**: 말문이 막힐 때 "이렇게 말해볼 수 있어요" 예시 3개
- 🎭 **주제/상황**: 자유 대화, 카페 주문, 여행/공항, 면접, 직장 스몰토크, 의견 말하기, 직접 주제 입력
- 📶 **레벨**: 초급 / 중급 / 고급에 맞춰 튜터 말투 조정
- 👂 **듣기 집중 모드**: 튜터 자막을 흐리게 가려 듣기 연습
- 📊 **세션 리포트**: 점수, 잘한 점, 반복된 실수, 오늘의 표현 (브라우저에 최근 30개 저장)

## 휴대폰만으로 쓰기 (PC 필요 없음)
앱은 휴대폰 브라우저에서 Claude API를 직접 호출합니다. 서버가 없고, GitHub Pages(무료)에 올려서 씁니다.

### 1. GitHub Pages 켜기 (처음 한 번)
1. GitHub에서 이 저장소 → **Settings** → **Pages**
2. **Build and deployment → Source**를 **GitHub Actions**로 선택
3. **Actions** 탭 → "Deploy to GitHub Pages" → **Run workflow** (이후에는 `public/`이 바뀔 때마다 자동 배포)
4. 몇 분 후 주소: **https://hyeonminmin.github.io/free_talk/**

### 2. 안드로이드 폰에 설치
1. 폰 **Chrome**에서 위 주소 접속
2. Chrome 메뉴(⋮) → **홈 화면에 추가** (또는 "앱 설치")
3. 앱을 열고 **Claude API 키**를 입력 → 저장 (키 확인 후 저장됨)
4. 마이크 권한 허용 후 대화 시작

### API 키 보안
- 키는 **이 휴대폰의 브라우저 저장소에만** 저장되고, Anthropic API로만 전송됩니다. 저장소·사이트에는 키가 없습니다.
- 사이트 주소를 아는 사람이 들어와도, 각자 자기 키를 입력해야 해서 내 키는 쓸 수 없습니다.
- 휴대폰을 남에게 빌려줄 때는 주의하세요. Console에서 **월 사용 한도**를 꼭 설정하세요.
- 키를 채팅·메신저·GitHub에 붙여 넣지 마세요. 노출되면 Console에서 바로 삭제하고 새로 만드세요.

## PC에서 미리보기
필요: Node.js 20.12 이상, Chrome 또는 Edge (음성 인식용)

```bash
npm install
npm start                # http://localhost:3000 접속 → 화면에서 API 키 입력
```

API 키는 [Claude Console](https://platform.claude.com/)에서 발급받을 수 있습니다.

> 마이크는 `localhost` 또는 HTTPS에서만 동작합니다.

## 구조
```
public/index.html          화면
public/app.js              음성 인식/합성, 대화, 피드백, 리포트 UI
public/tutor.js            튜터 프롬프트 + Claude API 호출 (브라우저에서 직접)
public/vendor/anthropic-sdk.js  브라우저용 Anthropic SDK 번들 (npm run build:sdk 로 재생성)
public/sw.js, manifest.webmanifest, icons/  홈 화면 앱(PWA) 설정
server.js                  PC 미리보기용 정적 서버
.github/workflows/pages.yml  GitHub Pages 자동 배포
```

모델은 빠르고 저렴한 `claude-haiku-5-5`를 사용합니다 (대화 1회 약 20원 수준의 추정치).
더 높은 품질이 필요하면 `public/tutor.js`의 `MODEL`을 `claude-sonnet-5-5`나 `claude-opus-5-5`로 바꿀 수 있습니다.
Console에서 월 사용 한도를 설정해두면 예상치 못한 요금을 막을 수 있습니다.
튜터 성격이나 주제는 `public/tutor.js`의 `SCENARIOS`, `tutorSystem()`에서 자유롭게 수정할 수 있습니다.
