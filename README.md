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

## 실행 방법
필요: Node.js 20.12 이상, Chrome 또는 Edge (음성 인식용)

```bash
npm install
cp .env.example .env     # .env 파일에 ANTHROPIC_API_KEY 입력
npm start                # http://localhost:3000 접속
```

API 키는 [Claude Console](https://platform.claude.com/)에서 발급받을 수 있습니다.
(`ant` CLI가 있다면 `ant auth login`으로 로그인해도 키 없이 동작합니다.)

> 마이크는 `localhost` 또는 HTTPS에서만 동작합니다.

## 안드로이드 폰 홈 화면에 설치하기
휴대폰은 https 주소가 있어야 마이크와 앱 설치가 됩니다. PC에서 무료 터널을 열어 주소를 만듭니다.

1. PC에서 서버 실행: `npm start`
2. [cloudflared 설치](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) 후, 다른 터미널에서
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   → `https://xxxx.trycloudflare.com` 주소가 출력됩니다.
3. 안드로이드 **Chrome**에서 그 주소 접속 → 마이크 권한 허용
4. Chrome 메뉴(⋮) → **홈 화면에 추가** (또는 "앱 설치") → 홈 화면에 Free Talk 아이콘이 생깁니다.

참고
- 터널 주소는 cloudflared를 다시 켤 때마다 바뀝니다. 주소가 바뀌면 새 주소에서 다시 설치하세요.
- PC가 켜져 있고 `npm start`와 터널이 실행 중일 때만 동작합니다.
- 터널 주소를 아는 사람은 누구나 접속할 수 있으니 주소를 공유하지 마세요.

## 구조
```
server.js          Express 서버 + Claude API 호출 (API 키는 서버에만 보관)
public/index.html  화면
public/app.js      음성 인식/합성, 대화, 피드백, 리포트 UI
public/style.css   스타일
```

| API | 역할 |
|---|---|
| `POST /api/chat` | 튜터 답변 (스트리밍, 빠른 응답을 위해 effort `low`) |
| `POST /api/feedback` | 문장 교정 (JSON 구조화 출력) – 튜터 답변과 병렬 실행 |
| `POST /api/hint` | 다음에 할 말 예시 |
| `POST /api/report` | 세션 종료 리포트 |

모델은 빠르고 저렴한 `claude-haiku-5-5`를 사용합니다 (대화 1회 약 20원 수준의 추정치).
더 높은 품질이 필요하면 `server.js`의 `MODEL`을 `claude-sonnet-5-5`나 `claude-opus-5-5`로 바꿀 수 있습니다.
Console에서 월 사용 한도를 설정해두면 예상치 못한 요금을 막을 수 있습니다.
튜터 성격이나 주제는 `server.js`의 `SCENARIOS`, `tutorSystem()`에서 자유롭게 수정할 수 있습니다.
