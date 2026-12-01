# 하네스 엔지니어링 한국어 LLM-Wiki: 스키마 (AGENTS.md)

이 파일이 위키 규칙의 **유일한 원천**이다. 규칙 값은 아래 `wiki-config` JSON 블록에만 있고, 이 산문은 의미와 절차만 적는다.
스킬(SKILL.md)은 절차만, `wiki-lint.mjs`는 문법과 검사 알고리즘만 가진다. 복제는 `--check-skills`가 잡는다.
스킬 파일은 `.agents/skills/`에서 편집한다. `.gjc/skills`는 그곳을 가리키는 심볼릭 링크이므로 링크는 건드리지 않는다.

## 목적과 계층

- raw: 불변 소스. `raw/learn-harness-engineering`(코스 원문), `raw/karpathy-llm-wiki.md`(방법론), 코스 밖 하네스 저장소 스냅숏 `raw/oh-my-claudecode`·`raw/gajae-code`, 사용자 작성 `raw/gjc-beginner-guide.html`(왕초보 가이드). 저장소는 `rawBaseline.repos`의 커밋, 파일은 `rawBaseline.files`의 sha256에 고정한다.
- 독자: 왕초보. 페이지는 '페이지 작성 규칙 > 왕초보 기준'을 따른다.
- wiki: LLM이 소유하는 Obsidian vault(`wiki/`). 번역이 아니라 학습 노트다.
- schema: 이 파일.
- 용도: 코스 순서 학습·복습, 하네스 설계 참고서.

## 절대 규칙

- raw/ 아래에서는 읽기 전용 명령만 쓴다. 쓰기, 설치, 빌드, 이동, chmod를 금지한다.
- 에이전트는 git commit, push, add, stash를 하지 않는다.
- 스킬과 스크립트에 규칙 값을 복제하지 않는다.
- 본문은 한국어로 쓰고, 식별자·경로·고유 용어는 원문 그대로 둔다.
- 이 파일이나 SKILL.md를 고친 뒤에는 새 세션을 연다(스킬 카탈로그는 세션 시작 때 만들어진다).

## 폴더와 명명

- 폴더는 `wiki-config.types`, lint가 무시할 디렉터리는 `ignoreDirs`를 따른다.
- 파일명은 `slugPattern`을 따르는 영문 slug다. 한국어 제목은 `title`과 `aliases`에 둔다.
- 소스 페이지 파일명은 `sourceMap.ids`의 ID와 같다. 경로는 `{types[kinds[kind]]}/{id}`다.
- 개념 페이지는 서로 다른 소스 ID 2개 이상(`conceptMinSourceIds`)에 근거할 때만 만든다. 단일 소스 개념은 소스 페이지 안에 쓰고 후보 마커를 붙인다.

## 링크 규칙

- 형식: `[[<folder>/<slug>]]`, `[[<folder>/<slug>|표시명]]`, `#heading`을 허용한다. 루트 메타 페이지(`rootMetaPages`)는 `[[index]]`처럼 폴더 없이 쓴다.
- 표 행 안에서는 별칭 구분자를 `\|`로 쓴다. 이스케이프하지 않은 `|`는 오류다.
- embed `![[...]]`는 금지한다. 내부 링크를 마크다운 형식 `[t](경로)`로 쓰지 않는다(외부 URL만 허용).
- raw 원문은 링크가 아니라 백틱 경로 텍스트로만 적는다.
- frontmatter `related`의 링크도 링크로 친다(inbound 포함).
- 아직 수집하지 않은 소스는 `pendingMarkerFormat`으로 쓴다. 비교표 셀도 같다. ID 없는 표기는 금지다.
- 단일 소스 개념은 `conceptCandidateFormat` 마커로 표시한다. 새 마커를 쓰기 전에 기존 마커를 검색해 같은 slug를 재사용한다.

## frontmatter

- 필수 필드는 `requiredFrontmatter`, 리스트 필드는 `listFields`, 필드의 역할은 `fieldRoles`를 따른다.
- 모든 문자열 스칼라와 리스트 항목은 **큰따옴표**로 감싼다. 이스케이프는 `\"`와 `\\`만 쓴다.
  예: `title: "프로젝트 01. 규칙 우선(Rules-First): 차이는 얼마나 클까"`
- 리스트는 블록 형식(`tags:` 다음 줄에 `  - "값"`)이고, 빈 리스트는 `[]`다. 인라인 `["a"]`는 쓰지 않는다.
- `updated`는 `datePattern`을 따르며 Asia/Seoul 기준이다.
- 소스 페이지 `sources`에는 자기 ID의 ko·en 주 경로가 모두 필수다. 보조(README-KO, README)·code 경로는 인용했을 때만 넣는다.
- Obsidian 속성 편집기를 쓰면 따옴표가 사라질 수 있으니 주의한다.
- tag의 의미와 목록은 `wiki-config.tags`(이름→설명)가 유일한 원천이다. 새 tag는 거기에 먼저 추가한다.

## wiki-config

```json wiki-config
{
  "version": 2,
  "lintCommand": "node .agents/skills/wiki-lint/scripts/wiki-lint.mjs",
  "scriptPath": ".agents/skills/wiki-lint/scripts/wiki-lint.mjs",
  "skillsDir": ".agents/skills",
  "skills": ["wiki-ingest", "wiki-query", "wiki-lint"],
  "wikiRoot": "wiki",
  "ignoreDirs": [".obsidian", ".trash"],
  "agentsMdMaxLines": 250,
  "longSourceBytes": 30000,
  "readChunkBytes": 12000,
  "types": {"lecture": "lectures", "project": "projects", "harness": "harness", "concept": "concepts", "synthesis": "syntheses", "index": "", "log": "", "overview": ""},
  "sourceTypes": ["lecture", "project", "harness"],
  "conceptType": "concept",
  "synthesisType": "synthesis",
  "rootMetaPages": ["index", "log", "overview"],
  "metaRoles": {"index": "index", "log": "log", "overview": "overview"},
  "requiredFrontmatter": ["type", "title", "aliases", "sources", "related", "tags", "updated"],
  "fieldRoles": {"type": "type", "title": "title", "aliases": "aliases", "sources": "sources", "related": "related", "tags": "tags", "updated": "updated"},
  "listFields": ["aliases", "sources", "related", "tags"],
  "emptySourcesAllowedTypes": ["index", "log", "overview"],
  "datePattern": "^\\d{4}-\\d{2}-\\d{2}$",
  "tags": {
    "type/lecture": "강의 소스 페이지", "type/project": "프로젝트 소스 페이지", "type/harness": "하네스 설계 소스 페이지",
    "type/concept": "개념 페이지", "type/synthesis": "query 답변을 저장한 종합 페이지", "type/meta": "index, log, overview 메타 페이지",
    "topic/harness-model": "하네스란 무엇인가, 에이전트 실패 원인 모델", "topic/instructions": "지시 파일 설계(AGENTS.md, CLAUDE.md 등)", "topic/system-of-record": "저장소를 단일 기록 원천으로 삼기",
    "topic/context-continuity": "세션을 넘는 맥락 연속성", "topic/initialization": "초기화 단계(init 스크립트, 환경 준비)", "topic/scope-control": "범위 통제, 과잉 행동과 미완결 방지",
    "topic/feature-list": "기능 목록 같은 하네스 원시 요소", "topic/verification": "검증, 종단 간 테스트, 완료 판정", "topic/observability": "런타임 관측성과 디버깅",
    "topic/clean-state": "세션 종료 시 깨끗한 상태 유지", "topic/role-separation": "역할 분리(생성기, 평가기, 계획자)", "topic/tools-extensibility": "도구와 확장 구조",
    "topic/loop-engineering": "루프 엔지니어링", "topic/graph-engineering": "그래프 엔지니어링"
  },
  "templates": {
    "lecture": ["왕초보 설명", "핵심 요약", "핵심 개념", "다른 강의·프로젝트와의 연결", "원문 경로"],
    "project": ["왕초보 설명", "목표", "연결 강의", "원문 경로"],
    "harness": ["왕초보 설명", "구조 요약", "다른 하네스와의 비교", "원문 경로"],
    "concept": ["왕초보 설명", "정의", "왜 중요한가", "등장하는 곳", "관련 개념", "상충·열린 질문"],
    "synthesis": ["질문", "답변", "작성일"],
    "overview": ["코스 종합", "강의 순서 학습 경로", "개념 지도"],
    "index": ["메타", "강의", "프로젝트", "하네스", "개념", "종합"],
    "log": []
  },
  "templateVariants": {"project": {"code": ["starter→solution 핵심 변경점"], "docOnly": ["핵심 실습 내용(문서 기반)"]}},
  "indexSections": {"메타": ["log", "overview"], "강의": ["lecture"], "프로젝트": ["project"], "하네스": ["harness"], "개념": ["concept"], "종합": ["synthesis"]},
  "indexLinePattern": "^- \\[\\[(?<target>[^\\]|]+)(\\|(?<label>[^\\]]+))?\\]\\] — .+$",
  "logHeadingPattern": "^## \\[(?<date>\\d{4}-\\d{2}-\\d{2})\\] (?<logType>ingest|query|lint) \\| (?<logTitle>.+)$",
  "logIngestType": "ingest",
  "ingestTitleIdPattern": "^(?<id>[a-z0-9]+(?:-[a-z0-9]+)*)(?: .*)?$",
  "pendingMarkerFormat": "{id} (미수집)",
  "pendingMarkerPattern": "(?<![\\w-])(?<id>[a-z0-9]+(?:-[a-z0-9]+)*) \\(미수집\\)",
  "conceptCandidateFormat": "`후보:{slug}`",
  "conceptCandidatePattern": "`후보:(?<slug>[a-z0-9]+(?:-[a-z0-9]+)*)`",
  "slugPattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
  "conflictSection": "상충·열린 질문",
  "conflictEmptyPattern": "^(없음|해당 없음)\\.?$",
  "overviewRules": {"learningPathSection": "강의 순서 학습 경로", "mustLinkTypes": ["lecture", "project", "harness"], "learningPathTypes": ["lecture"]},
  "staleRule": {"appliesTo": ["concept", "overview", "synthesis"]},
  "orphanRule": {"inboundExcludeFrom": ["index", "log"], "exemptTypes": ["index", "log", "overview"], "relatedCounts": true},
  "conceptMinSourceIds": 2,
  "sourceMap": {
    "root": "raw/learn-harness-engineering",
    "kinds": {"lectures": "lecture", "projects": "project", "harness-designs": "harness"},
    "paths": {"ko": "{root}/docs/ko/{kind}/{dir}/index.md", "en": "{root}/docs/en/{kind}/{dir}/index.md"},
    "ids": {
      "lecture-01": {"kind": "lectures", "dir": "lecture-01-why-capable-agents-still-fail", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-02": {"kind": "lectures", "dir": "lecture-02-what-a-harness-actually-is", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-03": {"kind": "lectures", "dir": "lecture-03-why-the-repository-must-become-the-system-of-record", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-04": {"kind": "lectures", "dir": "lecture-04-why-one-giant-instruction-file-fails", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-05": {"kind": "lectures", "dir": "lecture-05-why-long-running-tasks-lose-continuity", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-06": {"kind": "lectures", "dir": "lecture-06-why-initialization-needs-its-own-phase", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-07": {"kind": "lectures", "dir": "lecture-07-why-agents-overreach-and-under-finish", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-08": {"kind": "lectures", "dir": "lecture-08-why-feature-lists-are-harness-primitives", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-09": {"kind": "lectures", "dir": "lecture-09-why-agents-declare-victory-too-early", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-10": {"kind": "lectures", "dir": "lecture-10-why-end-to-end-testing-changes-results", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-11": {"kind": "lectures", "dir": "lecture-11-why-observability-belongs-inside-the-harness", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-12": {"kind": "lectures", "dir": "lecture-12-why-every-session-must-leave-a-clean-state", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-13": {"kind": "lectures", "dir": "lecture-13-loop-engineering", "code": [], "aux": ["{root}/docs/ko/lectures/{dir}/code/", "{root}/docs/en/lectures/{dir}/code/"]},
      "lecture-14": {"kind": "lectures", "dir": "lecture-14-graph-engineering", "code": [], "aux": ["{root}/docs/en/lectures/{dir}/code/"]},
      "project-01": {"kind": "projects", "dir": "project-01-baseline-vs-minimal-harness", "code": ["{root}/projects/{id}/starter/", "{root}/projects/{id}/solution/"], "aux": ["{root}/projects/{id}/README-KO.md", "{root}/projects/{id}/README.md"]},
      "project-02": {"kind": "projects", "dir": "project-02-agent-readable-workspace", "code": ["{root}/projects/{id}/starter/", "{root}/projects/{id}/solution/"], "aux": ["{root}/projects/{id}/README-KO.md", "{root}/projects/{id}/README.md"]},
      "project-03": {"kind": "projects", "dir": "project-03-multi-session-continuity", "code": ["{root}/projects/{id}/starter/", "{root}/projects/{id}/solution/"], "aux": ["{root}/projects/{id}/README-KO.md", "{root}/projects/{id}/README.md"]},
      "project-04": {"kind": "projects", "dir": "project-04-incremental-indexing", "code": ["{root}/projects/{id}/starter/", "{root}/projects/{id}/solution/"], "aux": ["{root}/projects/{id}/README-KO.md", "{root}/projects/{id}/README.md"]},
      "project-05": {"kind": "projects", "dir": "project-05-grounded-qa-verification", "code": ["{root}/projects/{id}/starter/", "{root}/projects/{id}/solution/"], "aux": ["{root}/projects/{id}/README-KO.md", "{root}/projects/{id}/README.md"]},
      "project-06": {"kind": "projects", "dir": "project-06-runtime-observability-and-debugging", "code": ["{root}/projects/{id}/starter/", "{root}/projects/{id}/solution/"], "aux": ["{root}/projects/{id}/README-KO.md", "{root}/projects/{id}/README.md"]},
      "project-07": {"kind": "projects", "dir": "project-07-loop-engineering-first-loop", "code": [], "aux": []},
      "project-08": {"kind": "projects", "dir": "project-08-graph-engineering-first-graph", "code": [], "aux": []},
      "claude-code": {"kind": "harness-designs", "dir": "claude-code", "code": [], "aux": ["{root}/docs/ko/harness-designs/index.md", "{root}/docs/en/harness-designs/index.md"]},
      "codex": {"kind": "harness-designs", "dir": "codex", "code": [], "aux": ["{root}/docs/ko/harness-designs/index.md", "{root}/docs/en/harness-designs/index.md"]},
      "deepseek": {"kind": "harness-designs", "dir": "deepseek", "code": [], "aux": ["{root}/docs/ko/harness-designs/index.md", "{root}/docs/en/harness-designs/index.md"]},
      "pi": {"kind": "harness-designs", "dir": "pi", "code": [], "aux": ["{root}/docs/ko/harness-designs/index.md", "{root}/docs/en/harness-designs/index.md"]},
      "oh-my-claudecode": {"kind": "harness-designs", "dir": "oh-my-claudecode", "paths": {"ko": "raw/oh-my-claudecode/README.ko.md", "en": "raw/oh-my-claudecode/README.md"}, "code": [], "aux": ["raw/oh-my-claudecode/"]},
      "gajae-code": {"kind": "harness-designs", "dir": "gajae-code", "paths": {"ko": "raw/gajae-code/README.ko.md", "en": "raw/gajae-code/README.md"}, "code": [], "aux": ["raw/gajae-code/", "raw/gjc-beginner-guide.html"]}
    }
  },
  "rawBaseline": {
    "recorded": "2026-11-06",
    "nodeVersion": "v26.12.0",
    "rawDir": "raw",
    "repos": [
      {"path": "raw/learn-harness-engineering", "head": "a9342ff471f2c0e60be0c08b9f4a7c502df4e442", "ignoredCount": 0},
      {"path": "raw/oh-my-claudecode", "head": "0564555b63dfedd158669c6799d53743abd7d6bf", "ignoredCount": 0},
      {"path": "raw/gajae-code", "head": "d4ecb353a21528c0df07fc36239ea648eecab357", "ignoredCount": 0}
    ],
    "files": [
      {"path": "raw/karpathy-llm-wiki.md", "sha256": "dc3efe98ae62f23dd08acad13aba2e95287beb20b6bec2f4af0423557fe37401"},
      {"path": "raw/gjc-beginner-guide.html", "sha256": "a3dedfe638cf7f5d2729eac04dc4f8298152b354d74b55640b296eb88a4a558b"}
    ],
    "rawTopLevel": ["karpathy-llm-wiki.md", "learn-harness-engineering", "oh-my-claudecode", "gajae-code", "gjc-beginner-guide.html"],
    "rawNoiseNames": [".DS_Store"]
  },
  "lintCodes": {
    "E1": "링크: 대상 없음, 형식 위반, embed, 표 안 비이스케이프 별칭",
    "E2": "고아 페이지(inbound 없음, related 포함)",
    "E3": "index 누락, 줄 형식 위반, 잘못된 섹션",
    "E4": "frontmatter 파싱·따옴표·필수 필드·리스트·날짜·type/폴더·빈 sources",
    "E5": "어휘 밖 tag",
    "E6": "sources 경로 없음, raw 밖, 미등록, 소스 페이지의 ko·en 주 경로 누락",
    "E7": "raw 변경: 저장소별 porcelain·HEAD, 기준선 파일 sha256, raw 최상위 항목",
    "W1": "개념 후보: 마커가 ID 2개 이상인데 개념 페이지 없음 / 개념 페이지가 있는데 마커 잔존",
    "W2": "개념 페이지 상충·열린 질문 섹션이 비어 있지 않음(보고용)",
    "W3": "오래됨: 링크하는 소스의 최신 ingest 날짜가 updated보다 늦음",
    "W4": "미수집 마커: 이미 수집됐거나 미등록 ID이거나 ID 없음",
    "W5": "개념 근거 부족: 서로 다른 소스 ID 수 미달",
    "W6": "raw ignored 줄 수가 기준선과 다름",
    "W7": "템플릿 필수 헤딩 누락",
    "W8": "log 헤딩 형식 위반 또는 ingest 제목이 등록 ID로 시작하지 않음",
    "W9": "overview 필수 섹션, 소스 페이지 링크, 학습 경로 링크 누락",
    "W10": "커버리지: 페이지 없는 sourceMap ID(전체 범위만)",
    "W11": "log 누락: 소스 페이지는 있는데 ingest 항목 없음"
  },
  "finalPromote": ["W4", "W5", "W6", "W7", "W8", "W9", "W10", "W11"]
}
```

## 워크플로

### ingest (소스 1개)
1. ID를 해석한다. 경로 인자면 `sourceMap`을 역으로 찾는다. 등록되지 않았으면 중단한다.
2. 원문을 읽는다(아래 '원문 읽기').
3. 소스 페이지를 쓴다. 섹션은 `templates`(프로젝트는 `templateVariants`)를 따른다.
4. `lintCommand --json`의 `candidates`를 본다. slug가 서로 다른 ID 2개 이상에 나타나면 개념 페이지를 만들거나 갱신하고(`sources`는 해당 ID들의 ko·en 주 경로) 관련 마커를 개념 링크로 바꾼다.
5. 이 ID의 미수집 마커를 위키 전체에서 링크로 바꾼다.
6. 하네스이면 모든 하네스 비교표를 갱신한다.
7. index에 줄을 추가한다(`indexLinePattern`). 자기 자신은 나열하지 않는다.
8. overview를 갱신한다: 수집된 모든 소스 페이지를 링크하고 강의는 `learningPathSection` 안에서 링크한다.
9. 기본 lint 종료 코드가 0이 될 때까지 고친다.
10. log에 항목을 추가한다(완료 마커).
11. `lintCommand --final --scope ingested`가 0이어야 다음 ID로 넘어간다.
재개 기준: 페이지가 있고, log ingest 항목이 있고, scoped final이 통과해야 완료로 본다.

### query
index 읽기 → 관련 페이지 정독 → 링크 인용 답변 → 저장 여부 질문 → (승인 시) 종합 페이지 작성(`sources` = 인용한 소스 페이지들의 ko·en 주 경로 합집합)과 인용한 주요 페이지 `related` 역링크 → index 갱신 → 기본 lint 0 → log `query` 항목 → scoped final 0.

### lint
기본 lint와 `--final --scope ingested` 실행 → 의미 검사(모순, 누락된 교차참조, 마커 없는 개념 제안은 보고만) → 안전한 자동 수정만(대상이 하나로 정해지는 깨진 링크, index 누락 줄, 도출 가능한 frontmatter) → 재실행 → log `lint` 항목. 전체 범위 `--final`은 사용자가 요청할 때와 최종 검증에서 실행한다.

### 도구 변경
스크립트나 `wiki-config`를 바꾸면 `--self-test`와 `--check-skills`가 0이어야 하고, 그 뒤 새 세션을 연다.

## 원문 읽기

- ko를 기준으로 읽고, 번역이 애매한 구간만 en의 같은 섹션과 대조한다.
- 보조 소스(code, README-KO, README)는 필요할 때 읽고 인용했을 때만 `sources`에 넣는다.
- 코스 밖 하네스(`paths` 재정의 ID): README ko·en이 주 경로이고, 동작 주장은 저장소의 스킬·에이전트·훅·설정 코드로 확인한 뒤 그 파일을 `sources`에 넣는다. README에만 있는 주장은 그렇다고 적는다.
- `raw/gjc-beginner-guide.html`은 사용자가 쓴 2차 자료다. 쉬운 설명의 본보기와 사용 순서 출처로 쓰고, 코드와 다르면 코드를 따르며 차이를 기록한다.
- 원문에 없는 주장(예: 개발 기간, 행사 이름)은 사용자 제시 전제로 표시하고, git 기록 같은 확인 가능한 사실과 나눠 쓴다.
- 소스가 `longSourceBytes`를 넘으면 `##` 헤딩 경계에서 `readChunkBytes` 이하로 나눠 읽는다. 줄 수가 아니라 바이트 기준이다.
- `raw/learn-harness-engineering/projects/shared/`는 프로젝트 공통 기반이다(비고). sourceMap에 없으므로 `sources`에 넣지 않는다.

## 페이지 작성 규칙

- 강의 핵심 개념: 개념 페이지가 있으면 링크하고, 단일 소스 개념이면 후보 마커와 함께 설명한다.
- 하네스 비교표: 행은 하위 시스템과 메커니즘, 열은 `sourceMap`의 하네스 ID 전체. 미수집 열은 미수집 마커로 쓴다.
- 왕초보 기준: 모든 소스·개념 페이지는 템플릿 첫 헤딩(왕초보 설명)에서 전문 용어 없이 "이게 뭐고, 왜 필요하고, 나는 뭘 하면 되나"를 3~8줄로 답하고 일상 비유를 하나 든다. 본문에서 용어는 처음 나올 때 괄호로 풀고, 명령·설정은 복사해 쓸 수 있게 코드로 적는다.
- 프로젝트: 코드가 있는 프로젝트는 starter→solution 변경점, 문서만 있는 프로젝트는 문서 기반 실습 내용.
- 소스 간 불일치(예: 프로젝트 개수 표기, 프로젝트 제목과 디렉터리명 차이)는 해당 페이지에 기록한다. 개념 간 모순은 개념 페이지 `conflictSection`에 양쪽 출처를 적는다.
- overview는 ingest마다 관련 부분만 갱신하고, 일괄 ingest가 끝나면 전체를 재종합한다.

## log

append-only다. 헤딩은 `logHeadingPattern`을 따르고 ingest 제목은 ID로 시작한다. 본문 불릿에 생성·갱신한 페이지 링크를 적는다. 사용자 체크포인트 승인은 `lint` 항목으로 남긴다.

## 확장 절차

비목표 소스를 추가하려면 `wiki-config`(`sourceMap.ids`, 코스 밖이면 ID의 `paths`, `rawBaseline`, 필요하면 `types`, `tags`, `templates`)를 먼저 고친다. 그다음 `--self-test`, `--check-skills`를 0으로 만들고 wiki-ingest를 실행한다.

## 스크립트 고유 문법

값이 아니라 문법이므로 `wiki-lint.mjs`에 구현하고 여기서 한 번만 선언한다.
- 위키링크: `[[대상]]`, `[[대상|별칭]]`, `[[대상#헤딩]]`, embed `![[대상]]`. 표 행 안의 별칭 구분자는 `\|`.
- 마크다운 링크 `[t](대상)`: 대상이 `scheme:`(예: https:)나 `#`로 시작하면 외부·앵커로 허용하고, 그 밖의 내부 링크는 E1이다.
- YAML 부분집합: `key: "문자열"`, `key: []`, `key:` 다음 줄 `  - "항목"`. 이스케이프는 `\"`, `\\`뿐.
- ATX 헤딩(`#`~`######`), 펜스 코드(``` 또는 ~~~)와 인라인 코드 안은 링크·헤딩 해석에서 제외한다.
- 설정 정규식의 명명 그룹 계약: `indexLinePattern`은 `target`, `logHeadingPattern`은 `date`·`logType`·`logTitle`, `ingestTitleIdPattern`과 `pendingMarkerPattern`은 `id`, `conceptCandidatePattern`은 `slug`.
- 플레이스홀더: `sourceMap` 경로의 `{root}`, `{kind}`, `{dir}`, `{id}`. 끝이 `/`인 항목은 접두사, 아니면 정확한 경로다. ID의 `paths`는 같은 키로 `sourceMap.paths`를 대신한다.
- `templateVariants`: 소스 ID의 `code`가 비어 있지 않으면 `code`, 비어 있으면 `docOnly` 변형을 쓴다.
- CLI: 기본, `--json`(wiki-lint/v1), `--final`(`finalPromote`를 오류로 승격), `--scope ingested`(W10 제외), `--self-test`, `--check-skills`. 종료 코드 0 통과, 1 오류, 2 설정 오류.
