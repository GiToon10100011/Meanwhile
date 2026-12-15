# Phase 0-B: cmux surface 전환 검증 결과

실험일: 2026-12-14 · 접근 방식: B (같은 pane에 surface=탭을 추가하고 선택만 바꾼다)

근거 표기: ✅ 실제로 실행해 확인 · ⚠️ 부분 확인 또는 조건부 · ❓ 아직 검증 못 함

## 1. 1단계: 대역(stand-in) 프로세스로 cmux 전환 동작 확인

실제 Claude 대신 `poc/fake-session.js`(1초마다 tick을 찍는 세션 대역)와 `poc/typing-stub.js`(자기 alt screen을 쓰는 타자 화면 대역)를 썼다. 전환 동작과 보존 여부를 비용 없이 먼저 보기 위해서다. 이 결과만으로 "Claude 세션이 보존된다"고 말할 수는 없고, 2단계에서 실제 Claude로 같은 항목을 다시 확인한다.

### 격리

- 테스트는 전용 workspace `meanwhile-poc`(`--focus false`로 생성)에서만 했다. 사용자의 실제 세션 workspace는 건드리지 않았다.
- 테스트 로그와 작업 디렉터리는 저장소 밖 scratchpad(`POC_LOG_DIR`)에 두었다.
- cmux.json, ghostty config, 단축키는 수정하지 않았다.

### 구성

- A = 세션 surface (`fake-session.js`), B = 같은 pane의 두 번째 탭 (`typing-stub.js`, `--focus false`로 추가)
- 전환은 `cmux focus-panel --panel <surface> --workspace <workspace>`, 비교는 `cmux read-screen --scrollback`, 상태는 `cmux debug-terminals`와 `cmux tree`

### 결과

| # | 항목 | 결과 | 근거 |
|---|---|---|---|
| 1 | 새 workspace / 새 탭을 포커스 없이 생성 | ✅ | `new-workspace --focus false`, `new-surface --focus false` 뒤에도 사용자가 선택한 workspace가 바뀌지 않았다 |
| 2 | 숨은 탭에서 명령이 시작됨 | ✅ | B를 선택하지 않은 채 만들었는데 스텁이 시작되어 pid 파일과 화면 출력이 생겼다 |
| 3 | 가려진 세션 프로세스 유지 | ✅ | A가 B 뒤에 가려진 뒤 37초 이상 동안 프로세스가 살아 있었고, 프로세스가 직접 쓴 `ticks.log`는 1~77까지 빠짐이 없었다 (이후 115까지도 계속 증가) |
| 4 | 가려진 세션의 화면 상태 보존 | ✅ (상태 기준) | `read-screen --scrollback` 비교에서 히스토리 30줄이 전후 동일하고, 보낸 문자열(`DRAFT-keep-me`)이 남아 있고, 숨은 동안의 tick이 화면에 이어진다. 처음 본 "tick 29→31 빠짐"은 읽기 오류였다. 대역에는 입력 상자가 없어 tty 에코가 tick 30 줄 앞에 붙었고(`DRAFT-keep-metick 0030`) 내 `^tick` 필터가 그 줄을 놓친 것이다. 프로세스가 직접 쓴 `ticks.log`에는 빠짐이 없다 |
| 5 | 런타임 유지 | ✅ | A의 `debug-terminals`가 `runtime=1 portal=live#1 teardown=nil`, `hidden=1 selected=0`이다 |
| 6 | 타자 화면의 키 입력이 세션으로 새지 않음 | ⚠️ | `send --surface B "hello-typing"`이 B에만 들어가고 A에는 0건이다. 단 대상 surface를 직접 지정한 전송이라 키보드 포커스 라우팅은 증명하지 못한다 |
| 7 | 타자 프로그램 `kill -9` | ✅ | 스텁이 죽은 뒤에도 A의 프로세스는 살아 있고 tick이 이어졌으며, 초안과 히스토리가 그대로다 |
| 8 | 타자 탭을 닫으면 세션이 다시 선택됨 | ✅ | `close-surface B` 뒤 A가 자동으로 `selected=1 focused=1`이 되었고 사용자 화면은 이동하지 않았다 |

### 발견한 문제와 한계

1. **`focus-panel`은 숨은 workspace의 surface에 쓰면 그 workspace까지 선택한다.** 사용자가 다른 workspace를 보고 있을 때 호출하면 사용자 화면이 테스트 workspace로 이동했다. 실행 직후 확인에서는 반영 전이라 이동을 놓쳤고, 몇 초 뒤에야 `selected`가 바뀐 것이 보여서 `select-workspace`로 원래 workspace로 되돌렸다. 즉 선택 상태는 비동기로 갱신되므로 호출 직후 확인은 믿을 수 없다. 사용자가 이미 그 workspace를 보고 있는 실제 사용 상황에서는 문제가 아니지만, 자동화 실험에서는 사용자 화면을 옮긴다.
2. **타자 프로그램이 비정상 종료하면 자동으로 세션으로 돌아오지 않는다.** B 탭이 셸 프롬프트로 남고 선택도 B에 머문다. 세션 A는 무사하지만 사용자가 직접 탭을 바꾸거나 B를 닫아야 한다. 복구 설계가 필요하다 (예: 명령을 `node stub; cmux focus-panel ...`처럼 감싸 종료 뒤 항상 세션으로 돌아오게 한다).
3. **이 단계는 숨은 workspace에서 한 실험이라 두 가지가 겹쳐 있다.** A는 "같은 pane의 다른 탭에 가려짐"과 "workspace 자체가 보이지 않음"이 동시에 적용됐다. 사용자가 workspace를 보고 있는 상태에서 탭만 바꾸는 실제 사용 흐름은 아직 시험하지 않았다.
4. **대역 프로세스다.** 실제 Claude의 렌더링(Ink 기반 inline 출력), 입력 상자, 크기 변경(SIGWINCH) 반응은 확인하지 못했다.
5. ❓ 키보드 포커스: 전환 뒤 키 입력이 어느 surface로 가는지는 `send`가 아니라 실제 키 입력으로 확인해야 한다.
6. ❓ 육안 확인: 복귀했을 때 화면이 시각적으로 깨지지 않는지는 사람이 봐야 한다.

## 2. 2단계: 실제 Claude Code(2.1.332)로 같은 항목 확인

전용 workspace의 같은 pane에 `claude`를 숨은 탭으로 띄웠다. 모델 호출 비용이 없도록 Claude 안에서는 `!` bash 모드 명령(45초짜리 tick 루프, 출력은 저장소 밖 로그에 기록)과 입력 초안(전송하지 않음)만 썼다. 이번에는 사용자가 보는 workspace가 선택된 상태에서 탭만 가려지는 경우(`hidden=1`, workspace는 보임)가 포함된다.

| # | 항목 | 결과 | 근거 |
|---|---|---|---|
| 9 | 실제 Claude를 포커스 없이 숨은 탭으로 생성 | ✅ | `new-surface --command claude --focus false` 뒤 선택된 workspace가 바뀌지 않았다. 신뢰하지 않은 폴더에서는 "이 폴더를 신뢰합니까" 질문에서 멈춰서, Claude 설정(신뢰 목록)을 건드리지 않으려고 이미 신뢰된 프로젝트 폴더에서 다시 띄웠다 |
| 10 | 가려진 Claude 안에서 실행 중인 명령이 계속 진행 | ✅ | 타자 탭 뒤에 가려진 동안 로그가 31 → 38 → 45줄로 증가했고 빠짐이 없다. 그 시점 Claude 탭은 `hidden=1 selected=0 visible=0 runtime=1 portal=live` |
| 11 | 같은 Claude 프로세스가 유지됨 | ✅ | 전환 전후 pid와 `--session-id`가 같고 계속 살아 있었다. 명령 종료 뒤 화면 아래의 "esc to interrupt"도 사라졌다 |
| 12 | 전송하지 않은 입력 초안 | ✅ | 입력 상자의 `❯ DRAFT-real-claude`가 전환 전, 가려진 동안, 복귀 뒤에 모두 같았다 |
| 13 | 타자 화면의 입력이 Claude로 새지 않음 | ⚠️ | 스텁은 `abc`(616263)와 `typed-while-claude-hidden`을 받았고 Claude 화면과 입력 상자에는 없다. 단 `cmux send --surface` 기준이다. 실제 키보드 기준은 3절에서 보완했다 |
| 14 | 타자 스텁이 ESC로 스스로 Claude 탭을 다시 선택 | ✅ | 2회 모두 스텁이 `focus-panel`을 호출했고 `cmux tree`에서 Claude 탭이 `[selected]`가 되었다 |
| 15 | 전환 중 PTY 크기 변화 | ⚠️ | 처음 한 번 보이기 전에는 캡처 크기로 약 39행×113열로 추정되고, 처음 표시된 뒤에는 `stty -f`로 측정한 68×239가 이후 모든 전환(숨김, 복귀)에서 그대로였다. 즉 첫 표시 때 한 번 리사이즈가 있었고 탭 전환 자체는 리사이즈를 일으키지 않았다 |

### 2단계에서 알게 된 것

1. **이 Claude는 fullscreen 렌더러로 보인다.** 화면 가장자리에 "N new messages (click) ↓" 표시가 있었다(관찰은 사실, 렌더러 이름은 추정). alt screen을 쓰는 방식 C가 맞지 않는다는 0-A 판단과 같은 방향이고, 같은 터미널 안의 별도 탭을 선택만 바꾸는 B는 영향이 없다.
2. **첫 표시 때 화면이 새 크기로 다시 그려진다.** 그래서 숨은 상태에서 찍은 화면과 처음 보인 뒤의 화면을 글자 단위로 비교하는 것은 의미가 없고(처음엔 그렇게 비교했다가 폭이 달라 취소했다), 보존 여부는 프로세스, 명령 진행, 입력 초안 같은 상태로 판단했다. 첫 표시 뒤 뷰포트가 맨 아래가 아니라 "2 new messages" 표시가 남아 있었다. 리사이즈 때문인지는 확인하지 못했다.
3. **`claude`를 띄우면 MCP 서버와 도우미 프로세스가 같이 뜬다** (npm exec 여러 개, Computer Use 도우미, caffeinate 등). 테스트가 끝나면 종료되는지 확인해야 한다.
4. **선택된 workspace는 나만 바꾸는 값이 아니다.** 실험 중 선택이 다른 workspace로 두 번 바뀐 것을 봤고(내가 부르지 않은 시점), 한 번은 내 전환 직전에 사용자가 `Meanwhile`이 아닌 workspace에 있었다. 나는 복구 대상을 `Meanwhile`로 고정해 두었기 때문에 그때 사용자를 `Meanwhile`로 옮겨 버렸다. 올바른 방식은 전환 직전에 선택된 workspace를 기록해 두었다가 그것으로 복구하는 것이다. 제품에서는 사용자가 이미 그 workspace에 있는 상태에서 탭만 바꾸므로 `select-workspace` 자체를 부르지 않는 것이 맞다.

### 아직 검증하지 못한 것

- 실제 키보드 입력의 포커스 라우팅과 복귀 뒤 화면은 3절에서 사용자가 직접 확인했다(1회). 스크롤 위치 유지는 따로 확인하지 않았다.
- ❓ 모델이 응답을 스트리밍하는 도중에 숨겼다가 돌아오는 경우(이번에는 `!` bash 명령만 썼다).
- ❓ 가려진 동안 창 크기를 바꿨다가 돌아오는 경우.
- ❓ 스텁은 키 입력이 정확히 1바이트 `1b`일 때만 ESC로 본다. 이번 환경에서는 실제 키보드 ESC가 그렇게 도착했지만, 키보드 확장 프로토콜을 쓰는 프로그램이나 다른 터미널에서도 같은지는 확인하지 못했다.

## 3. 수동 확인: 사용자가 직접 키보드로 입력

`cmux send`는 포커스를 우회하므로, 사용자가 `meanwhile-poc`를 직접 보며 실제 키보드로 확인했다.

### 1차 시도: 무효

스텁을 실행하라고 안내한 한 줄 명령이 붙여넣는 중에 3줄로 쪼개졌다. 그래서 환경변수 대입, 인자 없는 `node`, 스크립트 경로가 따로 실행되었고, `node`가 REPL을 열었다. 근거는 탭 화면(`Welcome to Node.js` 배너, `exit is not defined`, `zsh: permission denied: …/typing-stub.js`)과, 그 시각 이후 `typing-keys.log`에 새 항목이 없었다는 점이다. 사용자가 본 "ESC를 눌러도 반응 없음"은 REPL에서 ESC가 아무 동작도 하지 않기 때문이며 스텁의 결함이 아니다. 이 시도는 검증으로 세지 않는다. 원인은 안내한 명령이 길었던 것이라, 2차 시도에서는 환경변수를 박은 짧은 실행 스크립트를 썼다(surface 번호가 들어가는 머신 전용 파일이라 저장소 밖에 두었다).

### 2차 시도

| # | 항목 | 결과 | 근거 |
|---|---|---|---|
| 16 | 실제 키보드 입력이 스텁에 도착하고 Claude로 새지 않음 | ✅ | `typing-keys.log`에 ASCII 6자와 한글 `안`(`ec9588`)이 스텁에 도착했다. 같은 시각 Claude 입력 상자는 `❯ DRAFT-real-claude` 그대로이고 입력한 글자가 보이지 않는다(화면 확인) |
| 17 | 실제 키보드 ESC가 스텁에 도착 | ✅ | ESC가 `1b` 한 바이트로 기록되었고, 그 직후 스텁 프로세스가 종료되었다 |
| 18 | ESC로 Claude 탭 복귀 | ✅ | 사용자 보고("돌아옵니다"). `cmux tree`에서 Claude 탭이 `[selected]`이다 |
| 19 | 복귀 뒤 화면과 이어서 입력 | ✅ 사용자 육안 | 사용자 보고("전부 정상적으로 됩니다"). 입력 초안이 그대로인 것은 화면으로도 확인했다. 복귀 뒤 Claude에 입력한 글자는 사용자 보고만 있다 |

한계: 한 사용자, 한 환경에서 1회 확인했다. 입력에 한글 조합 입력기 1글자가 포함되었다.

## 4. 테스트 환경 정리

사용자 동의를 받은 뒤 내가 만든 것만 정리했다. 프로세스는 이름이 아니라 테스트 탭의 tty와 pid로 찾았다.

| 항목 | 결과 | 근거 |
|---|---|---|
| 테스트 Claude 종료 | ✅ | `Ctrl+C`로 입력 초안을 지운 뒤 `/exit`를 보냈다. Claude와 MCP 서버·도우미 프로세스 14개가 확인 시점에 모두 종료되었고, 그 tty에는 로그인 셸만 남았다 |
| 세션 대역 종료 | ✅ | `Ctrl+C` 뒤 프로세스가 사라졌다 |
| 테스트 workspace 닫기 | ✅ | `close-workspace`. 닫기 전후로 선택된 workspace가 같았다(그 시점 사용자가 보던 곳) |
| 사용자 workspace 보존 | ✅ 순서는 제외 | 14개에서 13개로 줄었고 정렬해 비교하면 `meanwhile-poc` 하나만 없어졌다. 목록 순서는 다른 workspace 하나가 맨 앞으로 바뀌었는데, 그곳에 약 45초 전 메시지가 제출된 기록이 있어 사용자 활동에 따른 이동으로 추정한다. cmux의 정렬 규칙은 확인하지 못했다 |
| 임시 파일 | 일부 | 실행 스크립트와 빈 샌드박스 폴더는 삭제했다. 로그는 이 문서의 근거라 저장소 밖 세션 임시 폴더에 남겼다 |

**정리 중 실수:** `cmux send`가 "입력창에 쓰던 글이 있다"며 거부되었는데, 뒤에 이어 붙인 `enter`는 성공 여부를 확인하지 않고 그대로 나갔다. 초안이 전송되었을 수 있어 확인했고, 스크롤백에 초안 문구가 0회, 모델 활동 표시가 0건이라 전송된 흔적은 없었다. 이후에는 `send`가 성공했을 때만 `enter`를 보냈다. `cmux send`의 이 거부 동작은 입력 중인 글을 덮어쓰지 않는 안전장치로 보인다.

## 5. 다음 단계

- Phase 0 최종 보고(9항목)를 낸다.

## 6. 재현 방법 (요약)

```bash
S=<scratch dir>; WS=$(cmux new-workspace --name meanwhile-poc --cwd "$S" --focus false \
  --command "POC_LOG_DIR=$S node poc/fake-session.js")          # A: 세션 대역
cmux new-surface --pane <pane of A> --workspace <ws> --focus false \
  --command "POC_LOG_DIR=$S MEANWHILE_RETURN_SURFACE=<A> MEANWHILE_RETURN_WORKSPACE=<ws> node poc/typing-stub.js"  # B
cmux read-screen --surface <A> --scrollback > before.txt         # 전환 전
cmux focus-panel --panel <B> --workspace <ws>                    # 전환 (사용자가 그 workspace를 보고 있을 때만)
cmux read-screen --surface <A> --scrollback > after.txt          # 비교
```
