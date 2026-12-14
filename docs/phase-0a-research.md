# Phase 0-A: 화면 전환 기술 조사

조사일: 2026-12-14 · 범위: 읽기 전용 조사. 기존 환경(셸 설정, 터미널 설정, Claude 설정, 단축키)은 수정하지 않았다.

근거 표기: ✅ 이 환경에서 직접 확인 · 📄 공식 문서 근거 · 🧠 추론(실험 안 함) · ❓ 미검증

## 1. 환경 (✅)

| 항목 | 값 |
|---|---|
| OS | macOS 26.6.2 (25G83), arm64, zsh |
| 현재 터미널 | cmux 0.65.2 (build 113), Ghostty 기반 (`TERM_PROGRAM=ghostty`, 1.3.2) |
| 설치된 터미널 | cmux.app, iTerm.app 3.7.6 (macOS Terminal.app은 이번에 점검 안 함) |
| 멀티플렉서 | tmux 3.8a (`/opt/homebrew/bin/tmux`, 조사 도중 사용자가 설치), GNU screen `/usr/bin/screen` 있음, zellij 없음 |
| 런타임 | node v22.23.4, python 3.11, cargo 있음 / go 없음 |
| Claude Code | 2.1.332. cmux 래퍼가 `--settings ~/.cmuxterm/claude-settings/*.json`로 실행하고 `cmux hooks claude spool-forwarder`가 상주 |
| 이 세션 | workspace `Meanwhile`, pane 1개 / surface 1개. claude 프로세스가 해당 TTY의 foreground 프로세스 그룹 (PGID = TPGID) |
| cmux 설정 | `~/.config/cmux/cmux.json`에 사용자 정의 shortcuts / actions / commands 없음 (기본값 주석뿐) |
| cmux 소켓 | `~/.local/state/cmux/cmux.sock`, access mode `cmuxOnly` (스킬 문서의 `/tmp/cmux.sock`과 다름) |
| Claude 렌더러 | classic으로 **추정** (settings에 `tui` 없음, `CLAUDE_CODE_NO_FLICKER` 미설정). `/tui`로 확인 필요 ❓ |

## 2. 접근 방식별 조사

### A. tmux

- 📄 tmux는 session > window > pane 구조이고 각 pane이 자체 pseudo terminal을 가진다. `select-window`, `last-window`, `display-popup`(분할 없이 겹쳐 띄우기), `attach-session`이 있다.
- ✅ 조사 시작 시점에는 tmux가 이 머신에 없었고, 이때 `cmux local-tmux`는 `Error: local-tmux requires tmux`로 실패했다. 이후 사용자가 tmux 3.8a를 설치했고, 설치 뒤에는 `cmux local-tmux list`가 정상 동작한다 (세션 0개, cmux 전용 소켓 `~/.cmux/local-tmux/server.sock` 사용, 기본 tmux 서버는 없음).
- 📄 **이미 실행 중인 프로세스를 tmux로 옮기는 도구(reptyr)는 macOS에서 동작하지 않는다.** /proc이 없고 ptrace가 제한적이다 (검색 요약 기준, 원문 미열람: https://utkarsh.bearblog.dev/a-macos-port-of-reptyr/). 따라서 지금 돌고 있는 Claude는 tmux로 이주 불가. 재시작이 필요하고 이는 요구사항("재실행하지 않는다")에 어긋난다.
- 📄 Claude Code 문서: tmux 3.6 이하는 synchronized output 미지원이라 깜빡임이 늘 수 있고, fullscreen 렌더러는 iTerm2 `tmux -CC`와 호환되지 않으며, 마우스 캡처 때문에 tmux 복사 모드가 안 먹는다.
- 🧠 cmux 래퍼/hook은 `CMUX_SURFACE_ID` 등 환경변수에 의존한다. tmux 서버가 오래된 환경을 들고 있으면 알림/상태 매핑이 어긋날 수 있다 ❓.
- 장점: cmux / iTerm2 / Terminal.app 어디서나 같은 방식. 격리 소켓(`tmux -L meanwhile -f <전용 conf>`)으로 사용자 tmux 설정과 분리 가능.

### B. cmux 네이티브

- ✅ 계층: window > workspace > pane > **surface(=pane 안의 탭)**. `cmux new-surface --pane <ref> --command <text> --focus false`는 같은 pane에 탭을 추가한다. 분할이 아니다.
- ✅ 이 workspace는 pane 1개 / surface 1개라서 탭을 하나 추가하면 정확히 요구하는 구조("분할 없이 화면 교체")가 된다.
- ✅ 기본 단축키가 이미 있다: 다음/이전 surface `⌘⇧]` / `⌘⇧[`, 번호 선택 `⌃1…9`. 단축키 설정을 건드리지 않아도 전환 자체는 가능하다.
- ✅ **가려진 surface도 계속 살아 있다.** `cmux debug-terminals`에서 선택되지 않은 workspace의 surface는 `hidden=1 visible=0 inWindow=0`인데도 `runtime=1 portal=live#1 teardown=nil`이다. 이 Claude 세션 자체가 지금 `hidden=1` 상태에서 도구를 실행하고 있다 (사용자가 보고 있는 workspace는 다른 workspace). 프로세스가 가려진 채 계속 실행됨은 확인.
- ❓ workspace 전환이 아니라 **같은 pane 안 탭 전환**에서도 같은 성질인지, 복귀 후 화면·스크롤·입력 초안이 그대로인지는 미검증.
- ✅ 검증 도구가 갖춰져 있다: `cmux read-screen --surface <ref> [--scrollback]`, `surface-health`, `debug-terminals`, `send` / `send-key`.
- ✅ 타자 화면은 별도 surface = 별도 PTY / 별도 프로세스 그룹이라, 이 프로그램이 죽어도 Claude의 PTY와 무관하다 (구조적 격리. kill 테스트는 0-B에서).
- ❓ 프로그램 방식 전환: `focus-panel`, 소켓 `surface.focus`(capability `surface.focus.v1`)가 탭 선택에 쓰이는지 미검증. `tab-action`에는 선택 동작이 없다.
- 전용 단축키: `cmux.json`의 `shortcuts.bindings` + `actions`(command/text 등)로 가능해 보이나 **전역 설정 수정이므로 동의 필요**. 프로젝트 로컬 `.cmux/cmux.json` 오버라이드로 격리 가능한지 ❓.
- 한계: cmux 전용. iTerm2 / Terminal.app에는 별도 어댑터가 필요하다.
- ❓ 타자 surface를 **누가 언제 만드는가**: Claude가 foreground라 사용자는 그 surface에서 셸 명령을 칠 수 없다. 후보는 (1) 미리 다른 surface에서 생성, (2) cmux action 단축키로 `meanwhile open` 실행, (3) 향후 `UserPromptSubmit` hook에서 자동 생성.

### C. Alternate Screen Buffer

- 📄 xterm ctlseqs: `CSI ? 1049 h`는 커서 저장 후 alternate buffer로 전환하며 비우고, `1049 l`은 normal buffer와 커서를 복원한다. 버퍼는 **하나뿐**이며 중첩되지 않는다. vim / less / htop이 쓰는 방식 (https://invisible-island.net/xterm/ctlseqs/ctlseqs.txt).
- 📄 Claude Code는 기본 classic(inline)이지만 `/tui fullscreen` 또는 `CLAUDE_CODE_NO_FLICKER=1`이면 **스스로 alternate screen을 점유**한다 (https://code.claude.com/docs/en/fullscreen). 이 경우 두 번째 프로그램이 쓸 버퍼가 없다.
- ✅ Claude는 TTY의 foreground 프로세스 그룹이고 입력을 읽고 있다. 🧠 같은 TTY에 다른 프로세스가 붙으면 (1) 키 입력 바이트를 두 프로세스가 경쟁해서 읽고, (2) Claude의 스피너·출력이 타자 화면 위에 섞여 쓰인다. 하나의 PTY에는 화면이 하나뿐이라 분리할 수단이 없다.
- 🧠 "외부 단축키"로 PTY에 입력을 주입하는 방식은 Accessibility 권한이나 전역 단축키가 필요하고, 안전 원칙(전역 단축키 변경 금지)과 충돌한다.
- 🧠 가능한 유일한 형태: Claude를 **내부 PTY에서 실행**하고 바깥 터미널을 소유하는 래퍼. 화면 에뮬레이션(VT 파서 + 그리드)을 직접 구현해야 하고, 처음부터 그 래퍼로 실행한 세션만 대상이다. 사실상 tmux를 새로 만드는 일이다.
- 결론: C 단독으로는 실행 중인 세션 보존이 불가능하다. 다만 **타자 화면 자체가 자기 PTY 안에서 alt screen을 쓰는 것**은 유효한 기법이다 (종료 시 깔끔히 복원).

## 3. 비교

| | A. tmux | B. cmux 네이티브 | C. alt screen |
|---|---|---|---|
| 이미 실행 중인 Claude 유지 | ❌ 이주 불가 (재시작 필요) | ✅ 가능성 높음 (기존 PTY를 건드리지 않음) | ❌ 같은 TTY 공유 불가 |
| 새 세션부터 | ✅ | ✅ | △ PTY 프록시 직접 구현 |
| 분할 없이 화면 교체 | ✅ window / popup | ✅ 같은 pane의 탭 | 해당 없음 |
| 추가 설치 | tmux (3.8a 설치됨) | 없음 | 없음 |
| 터미널 호환 | cmux / iTerm2 / Terminal | cmux 전용 | 이론상 전부 |
| Claude 사용 경험 변화 | 있음 (스크롤, 깜빡임, 마우스) | 없음 | 큼 |
| 구현 난이도 | 낮음~중간 | 낮음 | 매우 높음 |
| 사용자 설정 변경 | 전용 conf로 격리 가능 | 기본 단축키면 불필요 | - |

## 4. 추천 아키텍처

**"Claude의 프로세스와 PTY는 건드리지 않고, 어느 화면이 보이는지만 바꾼다."** 세션 보존이 구조적으로 보장되는 원칙이다.

```
meanwhile-typing   타자연습 TUI. 터미널 비의존, 자기 PTY, 내부적으로 alt screen 사용
switcher (adapter) openTyping() / back() / detectTerminal()
 ├ cmux      : 같은 pane에 surface(탭) 추가 + 선택      ← PoC 대상
 ├ tmux      : 격리 소켓 + window 전환 (신규 세션 전용)   ← 이식성 대안, 0-C
 ├ iTerm2    : AppleScript / Python API 탭 전환         ← 0-C에서 검증
 └ Terminal  : AppleScript 탭 전환                      ← 0-C에서 검증
```

PoC는 **B**로 진행한다. 이유: 이미 실행 중인 Claude를 보존할 수 있는 유일한 방식이고, 추가 설치와 설정 변경이 없으며, 검증 도구(`read-screen`, `debug-terminals`)가 이미 있다. A는 "신규 세션 전용 이식성 대안"으로 0-C에서 평가한다.

## 5. Phase 0-B 검증 계획 (승인 후)

격리 원칙: 실제 작업 중인 세션이 아니라 **테스트 전용 workspace**(`meanwhile-poc`)에서 일회용 Claude 세션으로 검증한다.

| # | 검증 | 판정 방법 |
|---|---|---|
| 1 | 전환 중 Claude 프로세스 유지 | pid / 시작 시각 불변, 전환 중에도 Claude가 만드는 타임스탬프 로그가 증가 |
| 2 | 복귀 후 화면 복원 | 전환 전후 `read-screen --scrollback` 비교 + 육안 확인 |
| 3 | 입력 초안 보존 | 프롬프트에 미전송 문구를 입력해 둔 채 전환 후 복귀, 문구 유지 |
| 4 | 타자 화면 키 입력 | 타자 화면에서 키 에코, 이때 Claude 쪽으로 입력이 새지 않음 |
| 5 | 복귀 후 포커스 | 복귀 직후 입력이 Claude로 가는지 |
| 6 | 타자 프로그램 비정상 종료 | `kill -9` 후 Claude surface 무영향 |
| 7 | 원상복구 | `meanwhile-poc` surface / workspace만 닫기, 샌드박스 디렉터리 삭제 |

## 6. 미검증 항목 요약

1. 같은 pane 탭 전환 시 숨은 Claude surface의 화면 / 스크롤 / 입력 초안 보존
2. 전환 후 포커스(firstResponder)와 키 입력 라우팅
3. 프로그램 방식 탭 선택 API (`focus-panel` / `surface.focus`)
4. 프로젝트 로컬 `.cmux/cmux.json` 단축키 격리 가능 여부
5. 현재 Claude 렌더러 모드 (`/tui`)
6. tmux 경로 실동작 (tmux 3.8a 설치됨. 3.6 이하에서 문제였던 synchronized output 관련 주의사항이 3.8a에서도 남는지는 미확인)

## 7. 출처

- Claude Code fullscreen 렌더링: https://code.claude.com/docs/en/fullscreen
- XTerm Control Sequences: https://invisible-island.net/xterm/ctlseqs/ctlseqs.txt
- tmux man page: https://man.openbsd.org/tmux.1
- cmux CLI contract: https://raw.githubusercontent.com/manaflow-ai/cmux/main/docs/cli-contract.md
- cmux 설정 스키마: https://raw.githubusercontent.com/manaflow-ai/cmux/main/web/data/cmux.schema.json
- cmux 단축키 데이터: https://raw.githubusercontent.com/manaflow-ai/cmux/main/web/data/cmux-shortcuts.ts
- reptyr macOS 이식 글 (검색 요약만 확인): https://utkarsh.bearblog.dev/a-macos-port-of-reptyr/
