#!/usr/bin/env node
// wiki-lint: 읽기 전용 위키 검사기. 규칙 값은 AGENTS.md의 wiki-config에서만 읽는다.
// 이 파일에는 문법(위키링크, YAML 부분집합, 헤딩, 코드 펜스)과 검사 알고리즘만 있다.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

class ConfigError extends Error {}

const REQUIRED_KEYS = [
  'version', 'lintCommand', 'scriptPath', 'skillsDir', 'skills', 'wikiRoot', 'ignoreDirs',
  'agentsMdMaxLines', 'longSourceBytes', 'readChunkBytes', 'types', 'sourceTypes', 'conceptType',
  'synthesisType', 'rootMetaPages', 'metaRoles', 'requiredFrontmatter', 'fieldRoles', 'listFields',
  'emptySourcesAllowedTypes', 'datePattern', 'tags', 'templates', 'templateVariants', 'indexSections',
  'indexLinePattern', 'logHeadingPattern', 'logIngestType', 'ingestTitleIdPattern',
  'pendingMarkerFormat', 'pendingMarkerPattern', 'conceptCandidateFormat', 'conceptCandidatePattern',
  'slugPattern', 'conflictSection', 'conflictEmptyPattern', 'overviewRules', 'staleRule', 'orphanRule',
  'conceptMinSourceIds', 'sourceMap', 'rawBaseline', 'lintCodes', 'finalPromote',
];
// 중첩 객체의 필수 키(스키마 형태). 값은 AGENTS.md가 정한다.
const REQUIRED_NESTED = {
  overviewRules: ['learningPathSection', 'mustLinkTypes', 'learningPathTypes'],
  staleRule: ['appliesTo'],
  orphanRule: ['inboundExcludeFrom', 'exemptTypes', 'relatedCounts'],
  sourceMap: ['root', 'kinds', 'paths', 'ids'],
  rawBaseline: ['rawDir', 'repos', 'files', 'rawTopLevel', 'rawNoiseNames'],
};
const PATTERN_GROUPS = {
  indexLinePattern: ['target'],
  logHeadingPattern: ['date', 'logType', 'logTitle'],
  ingestTitleIdPattern: ['id'],
  pendingMarkerPattern: ['id'],
  conceptCandidatePattern: ['slug'],
  datePattern: [],
  slugPattern: [],
  conflictEmptyPattern: [],
};

// ---------------------------------------------------------------- config

function parseConfig(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const opens = [];
  lines.forEach((l, i) => { if (/^```json wiki-config\s*$/.test(l)) opens.push(i); });
  if (opens.length !== 1) throw new ConfigError(`wiki-config 펜스가 ${opens.length}개 있다(정확히 1개 필요)`);
  let end = -1;
  for (let i = opens[0] + 1; i < lines.length; i++) if (/^```\s*$/.test(lines[i])) { end = i; break; }
  if (end < 0) throw new ConfigError('wiki-config 펜스가 닫히지 않았다');
  let cfg;
  try { cfg = JSON.parse(lines.slice(opens[0] + 1, end).join('\n')); }
  catch (e) { throw new ConfigError(`wiki-config JSON 파싱 실패: ${e.message}`); }
  return validateConfig(cfg);
}

function validateConfig(cfg) {
  const problems = [];
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new ConfigError('wiki-config가 객체가 아니다');
  for (const k of REQUIRED_KEYS) if (!(k in cfg)) problems.push(`키 누락: ${k}`);
  for (const [k, subs] of Object.entries(REQUIRED_NESTED)) {
    const o = cfg[k];
    if (!o || typeof o !== 'object' || Array.isArray(o)) { problems.push(`${k}가 객체가 아니다`); continue; }
    for (const s of subs) if (!(s in o)) problems.push(`키 누락: ${k}.${s}`);
  }
  if (problems.length) throw new ConfigError(problems.join('; '));
  const re = {};
  for (const [key, groups] of Object.entries(PATTERN_GROUPS)) {
    try { re[key] = new RegExp(cfg[key]); } catch (e) { problems.push(`${key} 정규식 오류: ${e.message}`); continue; }
    for (const g of groups) if (!cfg[key].includes(`(?<${g}>`)) problems.push(`${key}에 명명 그룹 ${g}가 없다`);
  }
  if (!cfg.pendingMarkerFormat.includes('{id}')) problems.push('pendingMarkerFormat에 플레이스홀더 id가 없다');
  if (!cfg.conceptCandidateFormat.includes('{slug}')) problems.push('conceptCandidateFormat에 플레이스홀더 slug가 없다');
  const sm = cfg.sourceMap;
  if (!sm || !sm.ids || !Object.keys(sm.ids).length) problems.push('sourceMap.ids가 비어 있다');
  else {
    for (const [id, v] of Object.entries(sm.ids)) {
      if (!(v.kind in sm.kinds)) problems.push(`${id}: kind가 sourceMap.kinds에 없다`);
      else if (!(sm.kinds[v.kind] in cfg.types)) problems.push(`${id}: kind의 type이 types에 없다`);
      if (!Array.isArray(v.code) || !Array.isArray(v.aux)) problems.push(`${id}: code/aux가 배열이 아니다`);
      if (v.paths !== undefined && (!v.paths || typeof v.paths !== 'object' || JSON.stringify(Object.keys(v.paths).sort()) !== JSON.stringify(Object.keys(sm.paths).sort()))) problems.push(`${id}: paths 재정의의 키가 sourceMap.paths와 다르다`);
    }
  }
  const rb = cfg.rawBaseline;
  if (!Array.isArray(rb.repos) || !rb.repos.every((r) => r && typeof r.path === 'string' && typeof r.head === 'string' && Number.isInteger(r.ignoredCount))) problems.push('rawBaseline.repos 항목은 path·head·ignoredCount를 가져야 한다');
  if (!Array.isArray(rb.files) || !rb.files.every((f) => f && typeof f.path === 'string' && typeof f.sha256 === 'string')) problems.push('rawBaseline.files 항목은 path·sha256을 가져야 한다');
  for (const [h, ts] of Object.entries(cfg.indexSections)) for (const t of ts) if (!(t in cfg.types)) problems.push(`indexSections ${h}: 미등록 type ${t}`);
  if (JSON.stringify(cfg.templates[cfg.metaRoles.index]) !== JSON.stringify(Object.keys(cfg.indexSections))) problems.push('index 템플릿과 indexSections 키가 다르다');
  for (const c of cfg.finalPromote) if (!(c in cfg.lintCodes)) problems.push(`finalPromote: 미등록 코드 ${c}`);
  for (const f of cfg.requiredFrontmatter) if (!Object.values(cfg.fieldRoles).includes(f)) problems.push(`fieldRoles에 ${f}가 없다`);
  if (problems.length) throw new ConfigError(problems.join('; '));
  cfg._re = re;
  return cfg;
}

function findRoot(start) {
  let dir = start;
  for (;;) {
    if (fs.existsSync(path.join(dir, 'AGENTS.md'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

// ---------------------------------------------------------------- 문법: YAML 부분집합, markdown

const QUOTED = /^"((?:[^"\\]|\\["\\])*)"$/;
const unquote = (s) => s.replace(/\\(["\\])/g, '$1');

function parseScalar(v) {
  const m = QUOTED.exec(v);
  if (m) return { value: unquote(m[1]) };
  if (v.startsWith('[')) return { error: '인라인 리스트는 쓸 수 없다(빈 리스트는 [] 만 허용)' };
  if (v.startsWith('"')) return { error: '큰따옴표 짝이 맞지 않거나 허용되지 않은 이스케이프가 있다' };
  return { error: '따옴표 없는 스칼라' };
}

function parseFrontmatter(lines) {
  const out = { data: null, errors: [], bodyStart: 0, keyLines: {}, itemLines: {} };
  if (lines[0] !== '---') { out.errors.push({ line: 1, message: 'frontmatter 시작 구분선이 없다' }); return out; }
  const close = lines.indexOf('---', 1);
  if (close < 0) { out.errors.push({ line: 1, message: 'frontmatter 종료 구분선이 없다' }); out.bodyStart = lines.length; return out; }
  out.bodyStart = close + 1;
  out.data = {};
  for (let i = 1; i < close; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    const m = /^([A-Za-z_][\w-]*):(?: (.*))?$/.exec(line);
    if (!m) { out.errors.push({ line: i + 1, message: `해석할 수 없는 frontmatter 줄: ${line}` }); continue; }
    const key = m[1];
    const val = (m[2] ?? '').trim();
    if (key in out.data) { out.errors.push({ line: i + 1, message: `중복 키: ${key}` }); continue; }
    out.keyLines[key] = i + 1;
    if (val === '') {
      const items = [];
      const itemLines = [];
      while (i + 1 < close && /^ {2}- /.test(lines[i + 1])) {
        i++;
        const r = parseScalar(lines[i].slice(4).trim());
        if (r.error) out.errors.push({ line: i + 1, message: `${key} 항목: ${r.error}` }); else items.push(r.value);
        itemLines.push(i + 1);
      }
      if (!items.length && !itemLines.length) { out.errors.push({ line: i + 1, message: `${key}: 값이 비었다(빈 리스트는 [])` }); continue; }
      out.data[key] = items;
      out.itemLines[key] = itemLines;
    } else if (val === '[]') {
      out.data[key] = [];
      out.itemLines[key] = [];
    } else {
      const r = parseScalar(val);
      if (r.error) out.errors.push({ line: i + 1, message: `${key}: ${r.error}` }); else out.data[key] = r.value;
    }
  }
  return out;
}

// 줄 단위 스캔: 펜스 여부, 현재 ## 섹션, 헤딩
function scanBody(lines, from) {
  const entries = [];
  let fence = null;
  let section = null;
  for (let i = from; i < lines.length; i++) {
    const text = lines[i];
    const e = { n: i + 1, text, fence: false, heading: null, section };
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(text);
    if (fence) {
      e.fence = true;
      if (f && f[1][0] === fence.ch && f[1].length >= fence.len && /^ {0,3}[`~]+\s*$/.test(text)) fence = null;
    } else if (f) {
      e.fence = true;
      fence = { ch: f[1][0], len: f[1].length };
    } else {
      const h = /^ {0,3}(#{1,6})\s+(.*?)\s*$/.exec(text);
      if (h) {
        e.heading = { level: h[1].length, text: h[2].replace(/\s+#+$/, '').trim() };
        if (e.heading.level <= 2) section = e.heading.level === 2 ? e.heading.text : null;
        e.section = section;
      }
    }
    entries.push(e);
  }
  return entries;
}

function stripInlineCode(s) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] !== '`') { out += s[i++]; continue; }
    let k = 0;
    while (s[i + k] === '`') k++;
    let j = i + k;
    let close = -1;
    while (j < s.length) {
      if (s[j] === '`') {
        let c = 0;
        while (s[j + c] === '`') c++;
        if (c === k) { close = j; break; }
        j += c;
      } else j++;
    }
    if (close < 0) { out += s.slice(i, i + k); i += k; continue; }
    out += ' '.repeat(close + k - i);
    i = close + k;
  }
  return out;
}

const WIKILINK = /(!?)\[\[([^\[\]\n]*)\]\]/g;
// 마크다운 링크 [t](대상). 외부 URL(scheme:)과 페이지 안 앵커(#)만 허용한다.
const MDLINK = /!?\[[^\]\n]*\]\(\s*<?([^)\s>]*)>?[^)]*\)/g;
const EXTERNAL_TARGET = /^([a-z][a-z0-9+.-]*:|#)/i;

function linkTarget(inner) {
  return inner.split('|')[0].replace(/\\+$/, '').split('#')[0].trim();
}

function extractLinks(entries) {
  const links = [];
  for (const e of entries) {
    if (e.fence) continue;
    const s = stripInlineCode(e.text);
    const table = /^\s*\|/.test(s);
    for (const m of s.matchAll(WIKILINK)) {
      const inner = m[2];
      links.push({
        target: linkTarget(inner), line: e.n, embed: m[1] === '!', section: e.section,
        tablePipe: table && /(^|[^\\])\|/.test(inner), via: 'body',
      });
    }
    const noWiki = s.replace(WIKILINK, (m) => ' '.repeat(m.length));
    for (const m of noWiki.matchAll(MDLINK)) {
      if (!EXTERNAL_TARGET.test(m[1])) links.push({ target: m[1], line: e.n, mdLink: true, section: e.section, via: 'body' });
    }
  }
  return links;
}

function extractRelatedLinks(fm, relatedKey) {
  const links = [];
  const items = fm.data?.[relatedKey];
  if (!Array.isArray(items)) return links;
  items.forEach((item, idx) => {
    const line = fm.itemLines[relatedKey]?.[idx] ?? fm.keyLines[relatedKey] ?? 1;
    const ms = [...item.matchAll(WIKILINK)];
    if (!ms.length) links.push({ target: null, raw: item, line, embed: false, via: 'related' });
    for (const m of ms) links.push({ target: linkTarget(m[2]), line, embed: m[1] === '!', tablePipe: false, via: 'related', section: null });
  });
  return links;
}

const headingsOf = (page, level) => page.body.filter((e) => e.heading && e.heading.level === level).map((e) => e.heading.text);

function sectionLines(page, name) {
  const out = [];
  let inSec = false;
  for (const e of page.body) {
    if (e.heading && e.heading.level <= 2) { inSec = e.heading.level === 2 && e.heading.text === name; continue; }
    if (inSec && !e.fence) out.push(e);
  }
  return out;
}

function walkWiki(dirAbs, ignore, prefix = '') {
  const out = [];
  const entries = fs.readdirSync(dirAbs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const d of entries) {
    if (d.isDirectory()) {
      if (ignore.includes(d.name)) continue;
      out.push(...walkWiki(path.join(dirAbs, d.name), ignore, `${prefix}${d.name}/`));
    } else if (d.isFile() && d.name.endsWith('.md')) out.push(`${prefix}${d.name}`);
  }
  return out;
}

// ---------------------------------------------------------------- sourceMap

const expand = (tpl, cfg, id) => {
  const v = cfg.sourceMap.ids[id];
  return tpl.replaceAll('{root}', cfg.sourceMap.root).replaceAll('{kind}', v.kind).replaceAll('{dir}', v.dir).replaceAll('{id}', id);
};
// ID의 paths 재정의가 있으면 같은 키 순서로 그 템플릿을 쓴다(코스 밖 원문 저장소용).
const primaryPaths = (cfg, id) => {
  const own = cfg.sourceMap.ids[id].paths;
  return Object.entries(cfg.sourceMap.paths).map(([k, t]) => expand(own ? own[k] : t, cfg, id));
};

function buildRegistry(cfg) {
  const reg = [];
  for (const [id, v] of Object.entries(cfg.sourceMap.ids)) {
    const exact = new Set(primaryPaths(cfg, id));
    const prefixes = [];
    for (const t of [...v.code, ...v.aux]) {
      const p = expand(t, cfg, id);
      if (p.endsWith('/')) prefixes.push(p); else exact.add(p);
    }
    reg.push({ id, exact, prefixes });
  }
  return reg;
}

function pathToId(reg, p) {
  for (const r of reg) {
    if (r.exact.has(p)) return r.id;
    for (const pre of r.prefixes) if (p.startsWith(pre) || `${p}/` === pre) return r.id;
  }
  return null;
}

const pageRelOfId = (cfg, id) => {
  const v = cfg.sourceMap.ids[id];
  return `${cfg.types[cfg.sourceMap.kinds[v.kind]]}/${id}`;
};

// ---------------------------------------------------------------- git, raw

function makeGit(cwd) {
  return (args) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
}

const cmpCode = (a, b) => {
  const pa = /^([A-Z]+)(\d+)$/.exec(a);
  const pb = /^([A-Z]+)(\d+)$/.exec(b);
  if (!pa || !pb) return a < b ? -1 : a > b ? 1 : 0;
  if (pa[1] !== pb[1]) return pa[1] < pb[1] ? -1 : 1;
  return Number(pa[2]) - Number(pb[2]);
};
const cmpIssue = (a, b) => cmpCode(a.code, b.code) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || a.line - b.line || (a.message < b.message ? -1 : a.message > b.message ? 1 : 0);

function checkRepo(root, b, r, git, add) {
  const repo = path.join(root, r.path);
  const info = { path: r.path, porcelainEmpty: null, head: null, headMatches: null, ignoredCount: null };
  const st = git(['--no-optional-locks', '-C', repo, 'status', '--porcelain=v1', '--untracked-files=all']);
  if (st.status !== 0) add('E7', r.path, 0, `git status 실행 실패: ${st.stderr.trim()}`);
  else {
    info.porcelainEmpty = st.stdout.trim() === '';
    if (!info.porcelainEmpty) add('E7', r.path, 0, `중첩 저장소 porcelain 출력이 비어 있지 않다(${st.stdout.trim().split('\n').length}줄)`);
  }
  const hd = git(['-C', repo, 'rev-parse', 'HEAD']);
  if (hd.status !== 0) add('E7', r.path, 0, 'git rev-parse HEAD 실행 실패');
  else {
    info.head = hd.stdout.trim();
    info.headMatches = info.head === r.head;
    if (!info.headMatches) add('E7', r.path, 0, `HEAD가 기준선과 다르다: ${info.head}`);
  }
  const ig = git(['--no-optional-locks', '-C', repo, 'status', '--porcelain=v1', '--ignored']);
  if (ig.status !== 0) add('W6', r.path, 0, 'git status --ignored 실행 실패');
  else {
    info.ignoredCount = ig.stdout.split('\n')
      .filter((l) => l.startsWith('!!') && !b.rawNoiseNames.includes(path.posix.basename(l.slice(3).replace(/\/$/, ''))))
      .length;
    if (info.ignoredCount !== r.ignoredCount) add('W6', r.path, 0, `ignored 항목 수 ${info.ignoredCount} (기준선 ${r.ignoredCount})`);
  }
  return info;
}

function checkRaw(root, cfg, git, add) {
  const b = cfg.rawBaseline;
  const repos = b.repos.map((r) => checkRepo(root, b, r, git, add));
  const files = b.files.map((f) => {
    const abs = path.join(root, f.path);
    if (!fs.existsSync(abs)) { add('E7', f.path, 0, '기준선 파일이 없다'); return { path: f.path, matches: false }; }
    const sha = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    if (sha !== f.sha256) add('E7', f.path, 0, `sha256이 기준선과 다르다: ${sha}`);
    return { path: f.path, matches: sha === f.sha256 };
  });
  const rawAbs = path.join(root, b.rawDir);
  const top = fs.existsSync(rawAbs) ? fs.readdirSync(rawAbs).filter((n) => !b.rawNoiseNames.includes(n)).sort() : [];
  const want = [...b.rawTopLevel].sort();
  const topLevelMatches = JSON.stringify(top) === JSON.stringify(want);
  if (!topLevelMatches) add('E7', b.rawDir, 0, `최상위 항목 집합이 기준선과 다르다: [${top.join(', ')}]`);
  return { repos, files, topLevelMatches };
}

// ---------------------------------------------------------------- lint 본체

function runLint({ root, cfg, final = false, scope = 'all', git }) {
  const issues = [];
  const add = (code, file, line, message) => issues.push({ code, file, line: line || 0, message });
  const F = cfg.fieldRoles;
  const wikiAbs = path.join(root, cfg.wikiRoot);
  if (!fs.existsSync(wikiAbs)) throw new ConfigError(`wikiRoot가 없다: ${cfg.wikiRoot}`);
  const ids = cfg.sourceMap.ids;
  const reg = buildRegistry(cfg);
  const folderToType = {};
  for (const [t, f] of Object.entries(cfg.types)) if (f !== '') folderToType[f] = t;
  const folders = new Set(Object.keys(folderToType));
  const metaNames = new Set(cfg.rootMetaPages);
  const slugRe = cfg._re.slugPattern;
  const rawDirPrefix = `${cfg.rawBaseline.rawDir}/`;

  // 페이지 로드
  const pages = new Map();
  for (const relMd of walkWiki(wikiAbs, cfg.ignoreDirs)) {
    const rel = relMd.slice(0, -3);
    const lines = fs.readFileSync(path.join(wikiAbs, relMd), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
    const fm = parseFrontmatter(lines);
    const body = scanBody(lines, fm.bodyStart);
    const parts = rel.split('/');
    const file = `${cfg.wikiRoot}/${relMd}`;
    const p = { rel, file, fm, body, base: parts[parts.length - 1], expectedType: null, type: null, effType: null, id: null, links: [] };
    pages.set(rel, p);
    if (!slugRe.test(p.base)) add('E4', file, 1, '파일명이 slugPattern을 따르지 않는다');
    if (parts.length === 1) {
      if (metaNames.has(p.base)) p.expectedType = p.base;
      else add('E4', file, 1, '루트에 허용되지 않은 페이지다');
    } else if (parts.length === 2 && folders.has(parts[0])) p.expectedType = folderToType[parts[0]];
    else add('E4', file, 1, '등록되지 않은 폴더 위치다');
  }
  for (const name of cfg.rootMetaPages) if (!pages.has(name)) add('E4', `${cfg.wikiRoot}/${name}.md`, 0, '루트 메타 페이지가 없다');

  // frontmatter, tag, sources
  for (const p of pages.values()) {
    const { fm } = p;
    for (const e of fm.errors) add('E4', p.file, e.line, e.message);
    const data = fm.data;
    if (data) {
      for (const f of cfg.requiredFrontmatter) if (!(f in data) && !(fm.errors.some((e) => e.message.startsWith(`${f}`)))) add('E4', p.file, 1, `필수 필드 누락: ${f}`);
      for (const [k, v] of Object.entries(data)) {
        const isList = cfg.listFields.includes(k);
        if (isList && !Array.isArray(v)) add('E4', p.file, fm.keyLines[k], `${k}는 리스트여야 한다`);
        if (!isList && typeof v !== 'string') add('E4', p.file, fm.keyLines[k], `${k}는 스칼라여야 한다`);
      }
      const t = data[F.type];
      if (typeof t === 'string') {
        if (!(t in cfg.types)) add('E4', p.file, fm.keyLines[F.type], `미등록 type: ${t}`);
        else {
          p.type = t;
          if (p.expectedType && p.expectedType !== t) add('E4', p.file, fm.keyLines[F.type], `type(${t})이 폴더 위치(${p.expectedType})와 맞지 않는다`);
        }
      }
      const u = data[F.updated];
      if (typeof u === 'string') {
        const okFmt = cfg._re.datePattern.test(u);
        const d = new Date(`${u}T00:00:00Z`);
        if (!okFmt || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== u) add('E4', p.file, fm.keyLines[F.updated], `updated 형식 위반: ${u}`);
      }
    }
    p.effType = p.type ?? p.expectedType;
    if (p.effType && cfg.sourceTypes.includes(p.effType)) {
      p.id = p.base;
      if (!(p.id in ids)) add('E4', p.file, 1, `소스 페이지 ID가 sourceMap에 없다: ${p.id}`);
      else if (cfg.sourceMap.kinds[ids[p.id].kind] !== p.effType) add('E4', p.file, 1, `ID ${p.id}의 kind와 type이 맞지 않는다`);
    }
    if (!data) continue;
    const sources = Array.isArray(data[F.sources]) ? data[F.sources] : null;
    if (sources && sources.length === 0 && p.type && !cfg.emptySourcesAllowedTypes.includes(p.type)) add('E4', p.file, fm.keyLines[F.sources], '이 type은 빈 sources를 허용하지 않는다');
    if (Array.isArray(data[F.tags])) {
      data[F.tags].forEach((tag, i) => { if (!(tag in cfg.tags)) add('E5', p.file, fm.itemLines[F.tags]?.[i] ?? fm.keyLines[F.tags], `어휘 밖 tag: ${tag}`); });
    }
    if (sources) {
      const norm = new Set();
      sources.forEach((s, i) => {
        const line = fm.itemLines[F.sources]?.[i] ?? fm.keyLines[F.sources];
        const n = path.posix.normalize(s);
        if (path.posix.isAbsolute(n) || !n.startsWith(rawDirPrefix)) { add('E6', p.file, line, `raw 밖 경로: ${s}`); return; }
        norm.add(n);
        if (!fs.existsSync(path.join(root, n))) add('E6', p.file, line, `존재하지 않는 경로: ${s}`);
        if (!pathToId(reg, n)) add('E6', p.file, line, `sourceMap에 등록되지 않은 경로: ${s}`);
      });
      if (p.id && p.id in ids) {
        for (const need of primaryPaths(cfg, p.id)) if (!norm.has(need)) add('E6', p.file, fm.keyLines[F.sources], `자기 ID의 주 경로 누락: ${need}`);
      }
    }
  }

  // 링크
  const relatedKey = F.related;
  const linkable = (rel) => pages.has(rel);
  for (const p of pages.values()) {
    p.links = [...extractLinks(p.body), ...extractRelatedLinks(p.fm, relatedKey)];
    for (const l of p.links) {
      if (l.target === null) { add('E1', p.file, l.line, `related 항목이 위키링크가 아니다: ${l.raw}`); continue; }
      if (l.embed) { add('E1', p.file, l.line, `embed는 금지다: ${l.target}`); continue; }
      if (l.mdLink) { add('E1', p.file, l.line, `내부 링크는 위키링크로 쓴다(마크다운 링크 금지): ${l.target}`); l.skip = true; continue; }
      if (l.tablePipe) add('E1', p.file, l.line, `표 행의 별칭 구분자는 이스케이프해야 한다: ${l.target}`);
      if (l.target === '') { l.skip = true; continue; }
      const parts = l.target.split('/');
      const okFormat = metaNames.has(l.target) || (parts.length === 2 && folders.has(parts[0]) && slugRe.test(parts[1]));
      if (!okFormat) { add('E1', p.file, l.line, `허용되지 않은 링크 형식: ${l.target}`); l.skip = true; continue; }
      if (!linkable(l.target)) { add('E1', p.file, l.line, `대상 페이지가 없다: ${l.target}`); l.skip = true; }
    }
  }
  const inbound = new Map();
  const excludeFrom = new Set(cfg.orphanRule.inboundExcludeFrom);
  for (const p of pages.values()) {
    if (excludeFrom.has(p.effType)) continue;
    for (const l of p.links) {
      if (l.skip || !l.target || l.embed || l.target === p.rel) continue;
      if (l.via === 'related' && !cfg.orphanRule.relatedCounts) continue;
      if (!inbound.has(l.target)) inbound.set(l.target, new Set());
      inbound.get(l.target).add(p.rel);
    }
  }
  const exempt = new Set(cfg.orphanRule.exemptTypes);
  for (const p of pages.values()) {
    if (p.effType && !exempt.has(p.effType) && !(inbound.get(p.rel)?.size)) add('E2', p.file, 1, '다른 페이지에서 오는 링크가 없다(고아)');
  }

  // index
  const indexName = cfg.metaRoles.index;
  const indexPage = pages.get(indexName);
  if (indexPage) {
    const entries = new Map();
    for (const e of indexPage.body) {
      if (e.fence || e.heading || !/^\s*[-*+]\s/.test(e.text)) continue;
      const m = cfg._re.indexLinePattern.exec(e.text);
      if (!m) { add('E3', indexPage.file, e.n, `index 줄이 indexLinePattern을 위반한다: ${e.text.trim()}`); continue; }
      const target = linkTarget(m.groups.target);
      if (target === indexName) { add('E3', indexPage.file, e.n, 'index는 자기 자신을 나열하지 않는다'); continue; }
      if (!e.section || !(e.section in cfg.indexSections)) { add('E3', indexPage.file, e.n, `등록되지 않은 index 섹션 아래의 줄: ${target}`); continue; }
      if (!entries.has(target)) entries.set(target, { section: e.section, line: e.n });
    }
    for (const p of pages.values()) {
      if (p.rel === indexName || !p.effType) continue;
      const en = entries.get(p.rel);
      if (!en) { add('E3', p.file, 1, 'index에 이 페이지가 없다'); continue; }
      if (!cfg.indexSections[en.section].includes(p.effType)) add('E3', indexPage.file, en.line, `${p.rel}가 자기 type의 섹션이 아닌 곳(${en.section})에 있다`);
    }
  }

  // E7, W6
  const rawInfo = checkRaw(root, cfg, git ?? makeGit(root), add);

  // log: W8과 ingest 날짜
  const ingestDates = new Map();
  const logPage = pages.get(cfg.metaRoles.log);
  if (logPage) {
    for (const e of logPage.body) {
      if (e.fence || !e.text.startsWith('## ')) continue;
      const m = cfg._re.logHeadingPattern.exec(e.text);
      if (!m) { add('W8', logPage.file, e.n, 'log 헤딩이 logHeadingPattern을 위반한다'); continue; }
      if (m.groups.logType !== cfg.logIngestType) continue;
      const tm = cfg._re.ingestTitleIdPattern.exec(m.groups.logTitle);
      if (!tm || !(tm.groups.id in ids)) { add('W8', logPage.file, e.n, 'ingest 제목이 등록된 ID로 시작하지 않는다'); continue; }
      const prev = ingestDates.get(tm.groups.id);
      if (!prev || m.groups.date > prev) ingestDates.set(tm.groups.id, m.groups.date);
    }
  }

  // 소스 커버리지
  const idsWithPage = Object.keys(ids).filter((id) => pages.has(pageRelOfId(cfg, id)));
  const collected = new Set(idsWithPage);
  const missingPages = Object.keys(ids).filter((id) => !collected.has(id)).sort();
  const missingLogIngest = idsWithPage.filter((id) => !ingestDates.has(id)).sort();
  if (scope !== 'ingested') for (const id of missingPages) add('W10', `${cfg.wikiRoot}/${pageRelOfId(cfg, id)}.md`, 0, `소스 페이지가 없다: ${id}`);
  for (const id of missingLogIngest) add('W11', `${cfg.wikiRoot}/${pageRelOfId(cfg, id)}.md`, 0, `log ingest 항목이 없다: ${id}`);

  // 후보 마커 (W1)
  const candMap = new Map();
  const candRe = new RegExp(cfg._re.conceptCandidatePattern.source, 'g');
  for (const p of pages.values()) {
    if (!p.id) continue;
    for (const e of p.body) {
      if (e.fence) continue;
      for (const m of e.text.matchAll(candRe)) {
        const slug = m.groups.slug;
        if (!candMap.has(slug)) candMap.set(slug, { slug, ids: new Set(), pages: new Set(), hits: [] });
        const c = candMap.get(slug);
        c.ids.add(p.id); c.pages.add(p.rel); c.hits.push({ file: p.file, line: e.n });
      }
    }
  }
  const conceptFolder = cfg.types[cfg.conceptType];
  const candidates = [];
  for (const c of [...candMap.values()].sort((a, b) => (a.slug < b.slug ? -1 : 1))) {
    const conceptExists = pages.has(`${conceptFolder}/${c.slug}`);
    candidates.push({ slug: c.slug, ids: [...c.ids].sort(), pages: [...c.pages].sort(), conceptExists });
    if (conceptExists) for (const h of c.hits) add('W1', h.file, h.line, `개념 페이지가 있는데 후보 마커가 남아 있다: ${c.slug}`);
    else if (c.ids.size >= cfg.conceptMinSourceIds) add('W1', c.hits[0].file, c.hits[0].line, `소스 ID ${c.ids.size}개에 나타난 후보의 개념 페이지가 없다: ${c.slug}`);
  }

  // 개념: W2, W5
  for (const p of pages.values()) {
    if (p.effType !== cfg.conceptType) continue;
    const body = sectionLines(p, cfg.conflictSection).filter((e) => e.text.trim() !== '');
    if (body.length && !body.every((e) => cfg._re.conflictEmptyPattern.test(e.text.trim()))) add('W2', p.file, body[0].n, `${cfg.conflictSection} 섹션에 내용이 있다(보고)`);
    const srcs = Array.isArray(p.fm.data?.[F.sources]) ? p.fm.data[F.sources] : [];
    const distinct = new Set(srcs.map((s) => pathToId(reg, path.posix.normalize(s))).filter(Boolean));
    if (distinct.size < cfg.conceptMinSourceIds) add('W5', p.file, p.fm.keyLines[F.sources] ?? 1, `서로 다른 소스 ID가 ${distinct.size}개뿐이다`);
  }

  // W3: 오래됨(log 날짜 기준)
  const linkedBySource = new Map();
  for (const p of pages.values()) {
    if (!p.id) continue;
    for (const l of p.links) {
      if (l.skip || !l.target || l.embed || l.target === p.rel) continue;
      if (!linkedBySource.has(l.target)) linkedBySource.set(l.target, new Set());
      linkedBySource.get(l.target).add(p.id);
    }
  }
  for (const p of pages.values()) {
    if (!cfg.staleRule.appliesTo.includes(p.effType)) continue;
    const upd = p.fm.data?.[F.updated];
    if (typeof upd !== 'string') continue;
    for (const id of [...(linkedBySource.get(p.rel) ?? [])].sort()) {
      const d = ingestDates.get(id);
      if (d && d > upd) { add('W3', p.file, p.fm.keyLines[F.updated] ?? 1, `${id}의 ingest(${d})가 updated(${upd})보다 늦다`); break; }
    }
  }

  // W4: 미수집 마커
  const suffix = cfg.pendingMarkerFormat.split('{id}')[1];
  const pendRe = new RegExp(cfg._re.pendingMarkerPattern.source, 'g');
  for (const p of pages.values()) {
    if (p.effType === cfg.metaRoles.log) continue; // log는 append-only라 과거 기록을 고칠 수 없다
    for (const e of p.body) {
      if (e.fence) continue;
      let valid = 0;
      for (const m of e.text.matchAll(pendRe)) {
        valid++;
        const id = m.groups.id;
        if (!(id in ids)) add('W4', p.file, e.n, `sourceMap에 없는 ID의 마커: ${id}`);
        else if (collected.has(id)) add('W4', p.file, e.n, `이미 수집된 ID의 마커: ${id}`);
      }
      const total = suffix ? e.text.split(suffix).length - 1 : 0;
      if (total > valid) add('W4', p.file, e.n, 'ID가 없거나 형식이 틀린 미수집 마커');
    }
  }

  // W7: 템플릿 (overview는 W9가 맡는다)
  const overviewName = cfg.metaRoles.overview;
  for (const p of pages.values()) {
    if (!p.effType || p.effType === overviewName) continue;
    let req = [...(cfg.templates[p.effType] ?? [])];
    const variants = cfg.templateVariants[p.effType];
    if (variants && p.id && p.id in ids) req = req.concat(ids[p.id].code.length ? variants.code : variants.docOnly);
    const have = new Set(headingsOf(p, 2));
    for (const h of req) if (!have.has(h)) add('W7', p.file, 1, `필수 헤딩 누락: ${h}`);
  }

  // W9: overview
  const overview = pages.get(overviewName);
  if (overview) {
    const have = new Set(headingsOf(overview, 2));
    for (const h of cfg.templates[overviewName] ?? []) if (!have.has(h)) add('W9', overview.file, 1, `필수 섹션 누락: ${h}`);
    const ov = overview.links.filter((l) => l.via === 'body' && !l.skip && !l.embed);
    for (const id of idsWithPage) {
      const type = cfg.sourceMap.kinds[ids[id].kind];
      if (!cfg.overviewRules.mustLinkTypes.includes(type)) continue;
      const rel = pageRelOfId(cfg, id);
      const hits = ov.filter((l) => l.target === rel);
      if (!hits.length) { add('W9', overview.file, 1, `수집된 소스 페이지가 overview에 링크되지 않았다: ${id}`); continue; }
      if (cfg.overviewRules.learningPathTypes.includes(type) && !hits.some((l) => l.section === cfg.overviewRules.learningPathSection)) add('W9', overview.file, hits[0].line, `${id}가 ${cfg.overviewRules.learningPathSection} 섹션에 링크되지 않았다`);
    }
  }

  // 결과 구성
  const promote = new Set(final ? cfg.finalPromote : []);
  const errors = [];
  const warnings = [];
  for (const i of issues) (i.code[0] === 'E' || promote.has(i.code) ? errors : warnings).push(i);
  errors.sort(cmpIssue);
  warnings.sort(cmpIssue);
  return {
    schema: 'wiki-lint/v1',
    mode: final ? 'final' : 'default',
    scope: scope === 'ingested' ? 'ingested' : 'all',
    summary: { errors: errors.length, warnings: warnings.length },
    errors,
    warnings,
    candidates,
    coverage: { idsTotal: Object.keys(ids).length, idsWithPage: idsWithPage.length, missingPages, missingLogIngest },
    raw: rawInfo,
  };
}

const exitOf = (rep) => (rep.summary.errors > 0 ? 1 : 0);

function printReport(rep) {
  for (const i of rep.errors) console.log(`오류 ${i.code} ${i.file}${i.line ? `:${i.line}` : ''} ${i.message}`);
  for (const i of rep.warnings) console.log(`경고 ${i.code} ${i.file}${i.line ? `:${i.line}` : ''} ${i.message}`);
  const warnByCode = {};
  for (const i of rep.warnings) warnByCode[i.code] = (warnByCode[i.code] ?? 0) + 1;
  const wsum = Object.entries(warnByCode).sort((a, b) => cmpCode(a[0], b[0])).map(([c, n]) => `${c}=${n}`).join(' ');
  console.log(`mode=${rep.mode} scope=${rep.scope} 오류 ${rep.summary.errors} · 경고 ${rep.summary.warnings}${wsum ? ` (${wsum})` : ''} · 소스 페이지 ${rep.coverage.idsWithPage}/${rep.coverage.idsTotal}`);
}

// ---------------------------------------------------------------- --check-skills

const quotedCtx = (text, tok) => {
  const e = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:\`${e}\`|"${e}"|'${e}')`).test(text);
};
const wordCtx = (text, tok) => {
  const e = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w-])${e}(?![\\w-])`).test(text);
};

function ruleTokens(cfg) {
  const sub = new Map(); // 부분 문자열 일치(고유한 값)
  const ctx = new Map(); // 문맥 고정 일치(일반 단어일 수 있는 값)
  const heads = new Map(); // 헤딩 문맥
  const addTo = (m, tok, label) => { if (typeof tok === 'string' && tok.length >= 2 && !m.has(tok)) m.set(tok, label); };
  for (const t of Object.keys(cfg.tags)) addTo(sub, t, 'tag');
  for (const [t, list] of Object.entries(cfg.templates)) for (const h of list) addTo(heads, h, `템플릿(${t})`);
  for (const v of Object.values(cfg.templateVariants)) for (const list of Object.values(v)) for (const h of list) addTo(heads, h, '템플릿 변형');
  for (const h of Object.keys(cfg.indexSections)) addTo(heads, h, 'index 섹션');
  addTo(heads, cfg.conflictSection, '규칙 파라미터');
  addTo(heads, cfg.overviewRules.learningPathSection, '규칙 파라미터');
  for (const t of Object.keys(cfg.types)) addTo(ctx, t, 'type 이름');
  for (const f of Object.values(cfg.types)) addTo(ctx, f, '폴더');
  for (const n of cfg.rootMetaPages) addTo(ctx, n, '루트 메타');
  addTo(ctx, cfg.logIngestType, 'log 유형');
  const wordIds = new Map();
  for (const [id, v] of Object.entries(cfg.sourceMap.ids)) {
    if (/[-\d]/.test(id)) addTo(sub, id, 'ID'); else addTo(wordIds, id, 'ID');
    if (v.dir.length > 8) addTo(sub, v.dir, 'dir');
  }
  for (const key of Object.keys(PATTERN_GROUPS)) addTo(sub, cfg[key], `패턴(${key})`);
  for (const f of [cfg.pendingMarkerFormat, cfg.conceptCandidateFormat]) {
    for (const part of f.split(/\{[a-z]+\}/)) addTo(sub, part.trim().replace(/^`+|`+$/g, '').trim(), '마커');
  }
  const b = cfg.rawBaseline;
  for (const r of b.repos) { addTo(sub, r.head, '기준선'); addTo(sub, r.path, '기준선'); }
  for (const f of b.files) { addTo(sub, f.sha256, '기준선'); addTo(sub, f.path, '기준선'); }
  for (const n of b.rawTopLevel) addTo(sub, n, '기준선');
  addTo(sub, cfg.sourceMap.root, 'sourceMap root');
  return { sub, ctx, heads, wordIds };
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');
}

function stringLiterals(text) {
  const out = [];
  const re = /(["'`])((?:\\[\s\S]|(?!\1)[^\\])*?)\1/g;
  for (const m of text.matchAll(re)) out.push(m[2]);
  return out;
}

function checkSkills({ root, cfg }) {
  const v = [];
  const tok = ruleTokens(cfg);
  const skillsAbs = path.join(root, cfg.skillsDir);
  for (const name of cfg.skills) {
    const rel = `${cfg.skillsDir}/${name}/SKILL.md`;
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) { v.push({ rule: 'a', file: rel, message: 'SKILL.md가 없다' }); continue; }
    const text = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const fmEnd = lines[0] === '---' ? lines.indexOf('---', 1) : -1;
    const fm = {};
    if (fmEnd < 0) v.push({ rule: 'a', file: rel, message: 'frontmatter가 없다' });
    else for (const l of lines.slice(1, fmEnd)) { const m = /^([\w-]+):\s*(.*)$/.exec(l); if (m) fm[m[1]] = m[2].replace(/^"(.*)"$/, '$1').trim(); }
    if (!fm.name) v.push({ rule: 'a', file: rel, message: 'frontmatter name이 없다' });
    else if (fm.name !== name) v.push({ rule: 'a', file: rel, message: `name(${fm.name})이 디렉터리명과 다르다` });
    if (!fm.description) v.push({ rule: 'a', file: rel, message: 'frontmatter description이 없다' });
    const bodyText = fmEnd < 0 ? text : lines.slice(fmEnd + 1).join('\n');
    const hit = (label, what) => v.push({ rule: 'b', file: rel, message: `규칙 값 복제(${label}): ${what}` });
    for (const [t, label] of tok.sub) if (bodyText.includes(t)) hit(label, t);
    for (const [t, label] of tok.wordIds) if (quotedCtx(bodyText, t)) hit(label, t);
    for (const [t, label] of tok.ctx) if (quotedCtx(bodyText, t)) hit(label, t);
    for (const [t, label] of tok.heads) {
      if (quotedCtx(bodyText, t) || bodyText.split('\n').some((l) => /^ {0,3}#{1,6}\s+/.test(l) && l.replace(/^ {0,3}#{1,6}\s+/, '').trim() === t)) hit(label, t);
    }
    for (const f of cfg.requiredFrontmatter) {
      const fieldRe = new RegExp(`^\\s*(?:[-*]\\s+)?\`?${f}\`?:(\\s|$)`, 'm');
      if (fieldRe.test(bodyText)) hit('필드 정의 형태', `${f}:`);
    }
    for (const s of [cfg.lintCommand, cfg.scriptPath, cfg.skillsDir]) if (bodyText.includes(s)) hit('경로', s);
  }
  if (fs.existsSync(skillsAbs)) {
    for (const d of fs.readdirSync(skillsAbs, { withFileTypes: true })) {
      if (d.isDirectory() && !cfg.skills.includes(d.name) && fs.existsSync(path.join(skillsAbs, d.name, 'SKILL.md'))) v.push({ rule: 'a', file: `${cfg.skillsDir}/${d.name}/SKILL.md`, message: 'config.skills에 없는 스킬이다' });
    }
  }
  const scriptAbs = path.join(root, cfg.scriptPath);
  if (!fs.existsSync(scriptAbs)) v.push({ rule: 'c', file: cfg.scriptPath, message: '스크립트가 없다' });
  else {
    const text = stripComments(fs.readFileSync(scriptAbs, 'utf8'));
    const lits = stringLiterals(text);
    const hit = (label, what) => v.push({ rule: 'c', file: cfg.scriptPath, message: `규칙 값 하드코딩(${label}): ${what}` });
    for (const [t, label] of tok.sub) if (text.includes(t)) hit(label, t);
    const exactSets = [tok.ctx, tok.heads, tok.wordIds];
    for (const set of exactSets) for (const [t, label] of set) if (lits.includes(t)) hit(label, t);
  }
  const agentsAbs = path.join(root, 'AGENTS.md');
  if (fs.existsSync(agentsAbs)) {
    const raw = fs.readFileSync(agentsAbs, 'utf8');
    const n = raw.endsWith('\n') ? raw.split('\n').length - 1 : raw.split('\n').length;
    if (n > cfg.agentsMdMaxLines) v.push({ rule: 'd', file: 'AGENTS.md', message: `${n}줄 (상한 ${cfg.agentsMdMaxLines})` });
  } else v.push({ rule: 'd', file: 'AGENTS.md', message: '파일이 없다' });
  return v;
}

// ---------------------------------------------------------------- --self-test

function selfTest(cfg) {
  const results = [];
  const rec = (name, ok, detail = '') => results.push({ name, ok, detail });
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-lint-selftest-'));
  try {
    runSelfTestCases(cfg, tmpBase, rec);
  } catch (e) {
    rec('self-test 실행', false, e.stack || String(e));
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
  const w = Math.max(...results.map((r) => r.name.length));
  console.log('결과  케이스');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(w)}${r.ok || !r.detail ? '' : `  ← ${r.detail}`}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`self-test: ${results.length - failed}/${results.length} PASS${failed ? ` · ${failed} FAIL` : ''}`);
  return failed === 0;
}

function runSelfTestCases(cfg, tmpBase, rec) {
  const F = cfg.fieldRoles;
  const DATE = '2026-11-05';
  const ids = Object.keys(cfg.sourceMap.ids);
  const typeOfId = (id) => cfg.sourceMap.kinds[cfg.sourceMap.ids[id].kind];
  const [T1, T2, T3] = cfg.sourceTypes;
  const pick = (t, needCode) => ids.find((i) => typeOfId(i) === t && (!needCode || cfg.sourceMap.ids[i].code.length > 0));
  const L = pick(T1);
  const P = pick(T2, true);
  const H = pick(T3);
  // X는 paths 재정의가 있는 하네스를 우선해 재정의 경로도 양성·음성 케이스로 덮는다.
  const X = ids.find((i) => typeOfId(i) === T3 && i !== H && cfg.sourceMap.ids[i].paths) ?? ids.find((i) => typeOfId(i) === T3 && i !== H);
  const folderOf = (t) => cfg.types[t];
  const Lr = `${folderOf(T1)}/${L}`;
  const Pr = `${folderOf(T2)}/${P}`;
  const Hr = `${folderOf(T3)}/${H}`;
  const Xr = `${folderOf(T3)}/${X}`;
  const C = 'shared-concept';
  const Cr = `${folderOf(cfg.conceptType)}/${C}`;
  const S = 'synth-one';
  const Sr = `${folderOf(cfg.synthesisType)}/${S}`;
  const [idxN, logN, ovN] = [cfg.metaRoles.index, cfg.metaRoles.log, cfg.metaRoles.overview];
  const tagList = Object.keys(cfg.tags);
  const q = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const titleOf = (r) => `${r} 제목: 부제`;
  const expandId = (tpl, id) => expand(tpl, cfg, id);
  const candOf = (slug) => cfg.conceptCandidateFormat.replace('{slug}', slug);
  const prim = (id) => primaryPaths(cfg, id);
  const aux = (id, i) => expandId(cfg.sourceMap.ids[id].aux[i], id);

  function fmText({ type, title, aliases = [], sources = [], related = [], tags = [tagList[0]] }) {
    const out = ['---'];
    const put = (k, v) => {
      if (Array.isArray(v)) {
        if (!v.length) out.push(`${k}: []`);
        else { out.push(`${k}:`); for (const x of v) out.push(`  - ${q(x)}`); }
      } else out.push(`${k}: ${q(v)}`);
    };
    put(F.type, type); put(F.title, title); put(F.aliases, aliases); put(F.sources, sources);
    put(F.related, related); put(F.tags, tags); put(F.updated, DATE);
    out.push('---', '');
    return out.join('\n');
  }
  function docText(title, headings, first = [], blank = []) {
    const out = [`# ${title}`, ''];
    headings.forEach((h, i) => {
      out.push(`## ${h}`, '');
      if (blank.includes(h)) return;
      if (i === 0) out.push(...first, '');
      out.push('내용 문장.', '');
    });
    return out.join('\n');
  }
  const headingsFor = (fcfg, id) => {
    const t = typeOfId(id);
    const base = fcfg.templates[t] ?? [];
    const v = fcfg.templateVariants[t];
    return v ? base.concat(fcfg.sourceMap.ids[id].code.length ? v.code : v.docOnly) : base;
  };

  function build({ pageIds, subset }) {
    const fcfg = structuredClone(cfg);
    fcfg.sourceMap.ids = Object.fromEntries(subset.map((i) => [i, cfg.sourceMap.ids[i]]));
    const wiki = new Map();
    const raw = new Map();
    const fileText = 'fake methodology\n';
    const fileSha = crypto.createHash('sha256').update(fileText).digest('hex');
    for (const f of cfg.rawBaseline.files) raw.set(f.path, fileText);
    for (const r of cfg.rawBaseline.repos) raw.set(`${r.path}/README.md`, 'fake\n');
    raw.set(`${cfg.rawBaseline.rawDir}/${cfg.rawBaseline.rawNoiseNames[0]}`, 'x');
    for (const id of subset) for (const p of prim(id)) raw.set(p, 'fake\n');
    for (const id of [L, P]) raw.set(`${aux(id, 0)}${aux(id, 0).endsWith('/') ? 'index.md' : ''}`, 'fake\n');
    raw.set(`${aux(L, 1)}index.md`, 'fake\n');
    raw.set('outside.md', 'fake\n');
    fcfg.rawBaseline.files = cfg.rawBaseline.files.map((f) => ({ ...f, sha256: fileSha }));
    const under = (p) => path.posix.relative(cfg.rawBaseline.rawDir, p).split('/')[0];
    fcfg.rawBaseline.rawTopLevel = [...new Set([...cfg.rawBaseline.files, ...cfg.rawBaseline.repos].map((x) => under(x.path)))];
    const has = (id) => pageIds.includes(id);
    const cell = (id) => (has(id) ? `[[${folderOf(T3)}/${id}\\|${id} 이름]]` : cfg.pendingMarkerFormat.replace('{id}', id));
    const table = [`| 항목 | ${cell(H)} | ${cell(X)} |`, '| --- | --- | --- |', '| 구조 | a | b |'];
    const cLink = `[[${Cr}|공유 개념]]`;
    for (const id of pageIds) {
      const t = typeOfId(id);
      const r = `${folderOf(t)}/${id}`;
      let first = [];
      let related = [];
      let sources = prim(id);
      if (id === L) { first = [cLink, `[[${Sr}|종합]]`, `후보 마커 ${candOf('solo-cand')}`]; related = [`[[${Cr}]]`, `[[${Sr}]]`]; }
      else if (id === P) { first = [cLink, `[[${Lr}|연결 강의]]`]; related = [`[[${Cr}]]`]; sources = sources.concat(aux(P, 0)); }
      else first = table;
      wiki.set(`${r}.md`, fmText({ type: t, title: titleOf(id), aliases: [`${id} 별칭`], sources, related, tags: [tagList[0], tagList[1]] }) + docText(titleOf(id), headingsFor(fcfg, id), first));
    }
    wiki.set(`${Cr}.md`, fmText({ type: cfg.conceptType, title: '공유 개념', aliases: ['개념 별칭'], sources: [...prim(L), ...prim(P)], tags: [tagList[0]] })
      + docText('공유 개념', cfg.templates[cfg.conceptType], [`[[${Lr}]]`, `[[${Pr}]]`], [cfg.conflictSection]));
    wiki.set(`${Sr}.md`, fmText({ type: cfg.synthesisType, title: '종합 질의', sources: [...prim(L), ...prim(H)], tags: [tagList[0]] })
      + docText('종합 질의', cfg.templates[cfg.synthesisType], [`[[${Lr}]]`, `[[${Hr}]]`]));
    // overview
    const ovH = cfg.templates[ovN];
    const lp = cfg.overviewRules.learningPathSection;
    const ov = [`# 개요`, ''];
    ovH.forEach((h, i) => {
      ov.push(`## ${h}`, '');
      if (h === lp) for (const id of pageIds.filter((x) => typeOfId(x) === T1)) ov.push(`- [[${folderOf(T1)}/${id}]]`);
      else if (i === 0) {
        ov.push(`[[${idxN}]] [[${logN}]]`);
        for (const id of pageIds.filter((x) => typeOfId(x) !== T1)) ov.push(`- [[${folderOf(typeOfId(id))}/${id}]]`);
      } else ov.push(`[[${Cr}]]`);
      ov.push('');
    });
    wiki.set(`${ovN}.md`, fmText({ type: ovN, title: '개요', tags: [tagList.at(-1)] }) + ov.join('\n'));
    // log
    const lg = ['# 로그', '', `[[${idxN}]]`, ''];
    for (const id of pageIds) lg.push(`## [${DATE}] ${cfg.logIngestType} | ${id} · 제목`, '', `- [[${folderOf(typeOfId(id))}/${id}]]`, '');
    lg.push(`## [${DATE}] lint | 기준선 · 오류 0`, '');
    wiki.set(`${logN}.md`, fmText({ type: logN, title: '로그' }) + lg.join('\n'));
    // index
    const ix = ['# 목차', ''];
    const allPages = [...pageIds.map((id) => `${folderOf(typeOfId(id))}/${id}`), Cr, Sr, logN, ovN];
    const typeOfRel = (r) => (r === logN || r === ovN ? r : (Object.entries(cfg.types).find(([, f]) => f !== '' && f === r.split('/')[0]) ?? [])[0]);
    for (const [h, ts] of Object.entries(cfg.indexSections)) {
      ix.push(`## ${h}`, '');
      for (const r of allPages) if (ts.includes(typeOfRel(r))) ix.push(`- [[${r}|${r}]] — 요약`);
      ix.push('');
    }
    wiki.set(`${idxN}.md`, fmText({ type: idxN, title: '목차', tags: [tagList.at(-1)] }) + ix.join('\n'));
    return { fcfg, wiki, raw };
  }

  const stubGit = (o = {}) => (args) => {
    if (args.includes('rev-parse')) {
      const at = args[args.indexOf('-C') + 1];
      const r = cfg.rawBaseline.repos.find((x) => path.resolve(at).endsWith(path.join(path.sep, x.path)));
      return { status: 0, stdout: `${o.head ?? r.head}\n`, stderr: '' };
    }
    if (args.includes('--ignored')) return { status: 0, stdout: o.ignored ?? '', stderr: '' };
    return { status: 0, stdout: o.porcelain ?? '', stderr: '' };
  };
  const rep = (wiki, rel, from, to) => {
    const t = wiki.get(rel);
    if (t === undefined || !t.includes(from)) throw new Error(`변형 대상 없음: ${rel} / ${from}`);
    wiki.set(rel, t.replace(from, to));
  };
  const dropLines = (wiki, rel, pred) => wiki.set(rel, wiki.get(rel).split('\n').filter((l) => !pred(l)).join('\n'));
  const setFmBlock = (wiki, rel, key, newLines) => {
    const lines = wiki.get(rel).split('\n');
    const i = lines.findIndex((l) => l.startsWith(`${key}:`));
    let j = i + 1;
    while (/^ {2}- /.test(lines[j])) j++;
    lines.splice(i, j - i, ...newLines);
    wiki.set(rel, lines.join('\n'));
  };
  const addAfterHeading = (wiki, rel, heading, line) => {
    const lines = wiki.get(rel).split('\n');
    const i = lines.findIndex((l) => l === `## ${heading}`);
    lines.splice(i + 2, 0, line);
    wiki.set(rel, lines.join('\n'));
  };
  const appendBody = (wiki, rel, text) => wiki.set(rel, `${wiki.get(rel)}\n${text}\n`);
  const sectionOfType = (t) => Object.entries(cfg.indexSections).find(([, ts]) => ts.includes(t))[0];

  let n = 0;
  function materialize(fx) {
    const dir = path.join(tmpBase, `c${n++}`);
    for (const [rel, content] of fx.wiki) { const f = path.join(dir, cfg.wikiRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); }
    for (const [rel, content] of fx.raw) { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); }
    return dir;
  }
  const lint = (fx, dir, { final = false, scope = 'ingested', git } = {}) => runLint({ root: dir, cfg: fx.fcfg, final, scope, git: git ?? stubGit() });
  const codes = (list) => [...new Set(list.map((i) => i.code))].sort(cmpCode);

  const baseSubset = [L, P, H, X];
  const fullSubset = [L, P, H, X];

  // ---- 양성
  function positive(name, opts, checks) {
    try {
      const fx = build(opts);
      const dir = materialize(fx);
      const problems = [];
      for (const c of checks) {
        const r = lint(fx, dir, c.run);
        const got = `${codes(r.errors)}|${codes(r.warnings)}|exit${exitOf(r)}`;
        if (got !== c.expect) problems.push(`${JSON.stringify(c.run)} → ${got} (기대 ${c.expect})`);
      }
      rec(name, problems.length === 0, problems.join(' ; '));
    } catch (e) { rec(name, false, e.message); }
  }
  positive('P1 양성: 기본(scope ingested) 오류·경고 0', { pageIds: [L, P, H], subset: baseSubset }, [{ run: { scope: 'ingested' }, expect: '||exit0' }]);
  positive('P1 양성: --final --scope ingested 0', { pageIds: [L, P, H], subset: baseSubset }, [{ run: { final: true, scope: 'ingested' }, expect: '||exit0' }]);
  positive('P1 전체 범위: W10 한 건만 경고(미수집 ID), exit 0', { pageIds: [L, P, H], subset: baseSubset }, [{ run: { scope: 'all' }, expect: '|W10|exit0' }]);
  positive('P1 전체 범위 --final: W10이 오류로 승격 exit 1', { pageIds: [L, P, H], subset: baseSubset }, [{ run: { final: true, scope: 'all' }, expect: 'W10||exit1' }]);
  {
    // 외부 URL·앵커 마크다운 링크, 코드 안 링크는 허용
    const fx = build({ pageIds: [L, P, H], subset: baseSubset });
    appendBody(fx.wiki, `${Lr}.md`, '[참고](https://example.com/a_(b)) [위로](#top) `[x](nope.md)`');
    const r = lint(fx, materialize(fx), { final: true, scope: 'ingested' });
    rec('P1 양성: 외부 URL·앵커 마크다운 링크는 허용', exitOf(r) === 0 && r.errors.length === 0, `${codes(r.errors)}|${codes(r.warnings)}`);
  }
  positive('P1 양성: raw ignored의 노이즈 파일(rawNoiseNames)은 W6 아님 (ARC-09r)', { pageIds: [L, P, H], subset: baseSubset }, [{ run: { final: true, scope: 'ingested', git: stubGit({ ignored: cfg.rawBaseline.rawNoiseNames.map((nm) => `!! docs/x/${nm}\n`).join('') }) }, expect: '||exit0' }]);
  {
    // A1: 수집 전 log에 남긴 미수집 마커는 수집 후에도 W4가 아니다(append-only)
    const fx = build({ pageIds: [L, P, H], subset: baseSubset });
    appendBody(fx.wiki, `${logN}.md`, `- ${cfg.pendingMarkerFormat.replace('{id}', L)}`);
    const r = lint(fx, materialize(fx), { final: true, scope: 'ingested' });
    rec('P1 양성: log의 과거 미수집 마커는 W4 아님 (A1)', !codes(r.warnings).includes('W4') && !codes(r.errors).includes('W4'), `${codes(r.errors)}|${codes(r.warnings)}`);
  }
  positive('P1full 양성: 전체 범위 --final 오류·경고 0 (ARC-14)', { pageIds: fullSubset, subset: fullSubset }, [{ run: { final: true, scope: 'all' }, expect: '||exit0' }]);
  {
    // paths 재정의 ID: 재정의한 en 주 경로가 빠지면 E6
    const fx = build({ pageIds: fullSubset, subset: fullSubset });
    setFmBlock(fx.wiki, Xr + '.md', F.sources, [`${F.sources}:`, `  - ${q(prim(X)[0])}`]);
    const r = lint(fx, materialize(fx), { final: true, scope: 'all' });
    rec('E6 paths 재정의 ID의 주 경로 누락', Boolean(cfg.sourceMap.ids[X].paths) && codes(r.errors).includes('E6'), `${X} ${codes(r.errors)}`);
  }
  {
    // 저장소 하나만 HEAD가 다르면 그 저장소 경로로 E7
    const fx = build({ pageIds: [L, P, H], subset: baseSubset });
    const last = cfg.rawBaseline.repos.at(-1);
    const git = (args) => (args.includes('rev-parse') && args[args.indexOf('-C') + 1].endsWith(path.join(path.sep, last.path)) ? { status: 0, stdout: `${'f'.repeat(40)}\n`, stderr: '' } : stubGit()(args));
    const r = lint(fx, materialize(fx), { git });
    const e7 = r.errors.filter((e) => e.code === 'E7');
    rec('E7 저장소별 HEAD 기준선', e7.length === 1 && e7[0].file === last.path, JSON.stringify(e7));
  }

  // ---- 음성
  const neg = [];
  const E = (name, code, mut, extra = {}) => neg.push({ name, code, mut, kind: 'E', ...extra });
  const W = (name, code, mut, extra = {}) => neg.push({ name, code, mut, kind: 'W', promote: extra.promote ?? true, ...extra });
  const lKo = prim(L)[0];

  E('E1 없는 대상', 'E1', (f) => appendBody(f.wiki, Lr + '.md', '[[concepts-nope/zzz]] [[' + folderOf(cfg.conceptType) + '/nope]]'));
  E('E1 허용되지 않은 형식(폴더 없음)', 'E1', (f) => appendBody(f.wiki, Lr + '.md', `[[${C}]]`));
  E('E1 embed', 'E1', (f) => appendBody(f.wiki, Lr + '.md', `![[${Cr}]]`));
  E('E1 내부 마크다운 링크', 'E1', (f) => appendBody(f.wiki, Lr + '.md', `[원문](../${prim(L)[0]}) [개념](${Cr}.md)`));
  E('E1 표 안 비이스케이프 |', 'E1', (f) => rep(f.wiki, Hr + '.md', `[[${Hr}\\|${H} 이름]]`, `[[${Hr}|${H} 이름]]`));
  E('E2 아무도 링크하지 않는 개념', 'E2', (f) => {
    const r = `${folderOf(cfg.conceptType)}/lonely-concept`;
    f.wiki.set(`${r}.md`, fmText({ type: cfg.conceptType, title: '외톨이', sources: [...prim(L), ...prim(P)] }) + docText('외톨이', cfg.templates[cfg.conceptType], [], [cfg.conflictSection]));
    addAfterHeading(f.wiki, `${idxN}.md`, sectionOfType(cfg.conceptType), `- [[${r}|외톨이]] — 요약`);
  });
  E('E3 index 누락', 'E3', (f) => dropLines(f.wiki, `${idxN}.md`, (l) => l.includes(`[[${Lr}|`)));
  E('E3 요약 없는 줄', 'E3', (f) => rep(f.wiki, `${idxN}.md`, `- [[${Lr}|${Lr}]] — 요약`, `- [[${Lr}|${Lr}]]`));
  E('E3 잘못된 섹션', 'E3', (f) => {
    dropLines(f.wiki, `${idxN}.md`, (l) => l.includes(`[[${Lr}|`));
    addAfterHeading(f.wiki, `${idxN}.md`, sectionOfType(T3), `- [[${Lr}|${Lr}]] — 요약`);
  });
  E('E4 비인용 `: ` 제목', 'E4', (f) => rep(f.wiki, Lr + '.md', `${F.title}: ${q(titleOf(L))}`, `${F.title}: ${titleOf(L)}`));
  E('E4 필수 필드 누락', 'E4', (f) => setFmBlock(f.wiki, Lr + '.md', F.aliases, []));
  E('E4 잘못된 날짜', 'E4', (f) => rep(f.wiki, Lr + '.md', `${F.updated}: "${DATE}"`, `${F.updated}: "2026/11/05"`));
  E('E4 존재하지 않는 달력 날짜', 'E4', (f) => rep(f.wiki, Lr + '.md', `${F.updated}: "${DATE}"`, `${F.updated}: "2026-13-45"`));
  E('E4 type·폴더 불일치', 'E4', (f) => rep(f.wiki, Lr + '.md', `${F.type}: ${q(T1)}`, `${F.type}: ${q(T2)}`));
  E('E4 허용되지 않은 빈 sources', 'E4', (f) => setFmBlock(f.wiki, Lr + '.md', F.sources, [`${F.sources}: []`]));
  E('E4 비인용 리스트 항목', 'E4', (f) => setFmBlock(f.wiki, Lr + '.md', F.tags, [`${F.tags}:`, `  - ${tagList[0]}`]));
  E('E4 리스트 필드가 스칼라', 'E4', (f) => setFmBlock(f.wiki, Lr + '.md', F.aliases, [`${F.aliases}: ${q('x')}`]));
  E('E4 인라인 리스트', 'E4', (f) => setFmBlock(f.wiki, Lr + '.md', F.tags, [`${F.tags}: [${q(tagList[0])}]`]));
  E('E5 어휘 밖 tag', 'E5', (f) => setFmBlock(f.wiki, Lr + '.md', F.tags, [`${F.tags}:`, `  - ${q('not/in-vocabulary')}`]));
  E('E6 존재하지 않는 경로(등록됨)', 'E6', (f) => setFmBlock(f.wiki, Pr + '.md', F.sources, [`${F.sources}:`, ...[...prim(P), aux(P, 1)].map((s) => `  - ${q(s)}`)]));
  E('E6 미등록 경로', 'E6', (f) => {
    const extra = `${cfg.sourceMap.root}/unregistered-extra.md`;
    f.raw.set(extra, 'fake\n');
    setFmBlock(f.wiki, Lr + '.md', F.sources, [`${F.sources}:`, ...[...prim(L), extra].map((s) => `  - ${q(s)}`)]);
  });
  E('E6 raw 밖 경로', 'E6', (f) => setFmBlock(f.wiki, Lr + '.md', F.sources, [`${F.sources}:`, ...[...prim(L), 'outside.md'].map((s) => `  - ${q(s)}`)]));
  E('E6 en 주 경로 누락', 'E6', (f) => setFmBlock(f.wiki, Lr + '.md', F.sources, [`${F.sources}:`, `  - ${q(prim(L)[0])}`]));
  const e7 = (name, extra) => E(name, 'E7', () => {}, extra);
  e7('E7 porcelain 비어 있지 않음(스텁)', { git: { porcelain: ' M docs/x.md\n' } });
  e7('E7 HEAD 불일치(스텁)', { git: { head: 'f'.repeat(40) } });
  e7('E7 sha256 불일치', { rawMut: (raw) => raw.set(cfg.rawBaseline.files.at(-1).path, 'changed\n') });
  e7('E7 기준선 파일 없음', { rawMut: (raw) => raw.delete(cfg.rawBaseline.files[0].path) });
  e7('E7 raw 최상위 항목 불일치', { rawMut: (raw) => raw.set(`${cfg.rawBaseline.rawDir}/unexpected-top.md`, 'x') });
  W('W1(a) 후보 마커 ID 2개, 개념 없음', 'W1', (f) => { for (const r of [Lr, Pr]) appendBody(f.wiki, `${r}.md`, candOf('fresh-cand')); }, { promote: false });
  W('W1(b) 개념 있는데 마커 잔존', 'W1', (f) => appendBody(f.wiki, Lr + '.md', candOf(C)), { promote: false });
  W('W2 상충·열린 질문 보고', 'W2', (f) => addAfterHeading(f.wiki, Cr + '.md', cfg.conflictSection, '출처 A와 B가 다르다.'), { promote: false });
  W('W3 오래된 updated(log 날짜 기준)', 'W3', (f) => rep(f.wiki, Cr + '.md', `${F.updated}: "${DATE}"`, `${F.updated}: "2000-01-01"`), { promote: false });
  W('W4 수집된 ID의 미수집 마커', 'W4', (f) => appendBody(f.wiki, Hr + '.md', cfg.pendingMarkerFormat.replace('{id}', L)));
  W('W4 미등록 ID의 마커', 'W4', (f) => appendBody(f.wiki, Hr + '.md', cfg.pendingMarkerFormat.replace('{id}', 'zzz-unknown')));
  W('W4 ID 없는 마커', 'W4', (f) => appendBody(f.wiki, Hr + '.md', `하네스${cfg.pendingMarkerFormat.replace('{id}', '')}`));
  W('W5 한 ID의 ko+en+aux만 근거', 'W5', (f) => setFmBlock(f.wiki, Cr + '.md', F.sources, [`${F.sources}:`, ...[...prim(L), aux(L, 1)].map((s) => `  - ${q(s)}`)]));
  W('W6 raw ignored 불일치(스텁)', 'W6', () => {}, { git: { ignored: '!! node_modules/\n' } });
  W('W7 템플릿 헤딩 누락', 'W7', (f) => rep(f.wiki, Lr + '.md', `## ${cfg.templates[T1][0]}\n`, ''));
  W('W7 프로젝트 code variant 헤딩 누락', 'W7', (f) => rep(f.wiki, Pr + '.md', `## ${cfg.templateVariants[T2].code[0]}\n`, ''));
  W('W8 log 헤딩 형식 위반', 'W8', (f) => appendBody(f.wiki, `${logN}.md`, '## 날짜 없는 헤딩'));
  W('W8 ingest 제목이 ID로 시작하지 않음', 'W8', (f) => rep(f.wiki, `${logN}.md`, `${cfg.logIngestType} | ${L} · 제목`, `${cfg.logIngestType} | 제목만`));
  W('W9 overview에 소스 페이지 링크 없음', 'W9', (f) => dropLines(f.wiki, `${ovN}.md`, (l) => l === `- [[${Pr}]]`));
  W('W9 강의가 학습 경로 섹션에 없음', 'W9', (f) => { dropLines(f.wiki, `${ovN}.md`, (l) => l === `- [[${Lr}]]`); rep(f.wiki, `${ovN}.md`, `[[${idxN}]] [[${logN}]]`, `[[${idxN}]] [[${logN}]] [[${Lr}]]`); });
  W('W9 overview 필수 섹션 누락', 'W9', (f) => rep(f.wiki, `${ovN}.md`, `## ${cfg.templates[ovN].at(-1)}\n`, ''));
  W('W10 페이지 없는 sourceMap ID(전체 범위)', 'W10', () => {}, { scope: 'all' });
  W('W11 log ingest 항목 누락', 'W11', (f) => {
    const lines = f.wiki.get(`${logN}.md`).split('\n');
    const i = lines.findIndex((l) => l.includes(`${cfg.logIngestType} | ${L} ·`));
    lines.splice(i, 4);
    f.wiki.set(`${logN}.md`, lines.join('\n'));
  });

  for (const c of neg) {
    try {
      const fx = build({ pageIds: [L, P, H], subset: baseSubset });
      if (c.mut) c.mut({ wiki: fx.wiki, raw: fx.raw });
      if (c.rawMut) c.rawMut(fx.raw);
      const dir = materialize(fx);
      const git = c.git ? stubGit(c.git) : undefined;
      const scope = c.scope ?? 'ingested';
      const problems = [];
      const r1 = lint(fx, dir, { scope, git });
      if (c.kind === 'E') {
        if (!codes(r1.errors).includes(c.code)) problems.push(`기본 모드 오류 ${codes(r1.errors)} (기대 ${c.code})`);
        if (exitOf(r1) !== 1) problems.push('기본 모드 exit 1 아님');
      } else {
        if (!codes(r1.warnings).includes(c.code)) problems.push(`기본 모드 경고 ${codes(r1.warnings)} (기대 ${c.code})`);
        if (r1.errors.length || exitOf(r1) !== 0) problems.push(`기본 모드에서 오류 ${codes(r1.errors)}`);
        const r2 = lint(fx, dir, { final: true, scope, git });
        if (c.promote) {
          if (!codes(r2.errors).includes(c.code) || exitOf(r2) !== 1) problems.push(`--final에서 ${c.code}가 오류(exit 1)로 승격되지 않았다`);
        } else if (!codes(r2.warnings).includes(c.code) || r2.errors.length) problems.push(`--final에서도 ${c.code}는 경고여야 한다`);
      }
      rec(`${c.name}`, problems.length === 0, problems.join(' ; '));
    } catch (e) { rec(c.name, false, e.message); }
  }

  // ---- JSON 스키마·정렬
  try {
    const fx = build({ pageIds: [L, P, H], subset: baseSubset });
    appendBody(fx.wiki, Lr + '.md', `![[${Cr}]] [[nope/zzz]]`);
    setFmBlock(fx.wiki, Lr + '.md', F.tags, [`${F.tags}:`, `  - ${q('not/in-vocabulary')}`]);
    const dir = materialize(fx);
    const r = JSON.parse(JSON.stringify(lint(fx, dir)));
    const keys = Object.keys(r).join(',');
    const sorted = r.errors.every((e, i, a) => i === 0 || cmpIssue(a[i - 1], e) <= 0);
    const ok = r.schema === 'wiki-lint/v1' && keys === 'schema,mode,scope,summary,errors,warnings,candidates,coverage,raw' && sorted && r.errors.length >= 3
      && Object.keys(r.raw).join(',') === 'repos,files,topLevelMatches'
      && r.raw.repos.length === cfg.rawBaseline.repos.length && r.raw.repos.every((x) => x.headMatches && x.porcelainEmpty)
      && r.raw.files.length === cfg.rawBaseline.files.length && r.raw.files.every((x) => x.matches);
    rec('JSON 스키마 wiki-lint/v1 키·정렬', ok, ok ? '' : keys);
  } catch (e) { rec('JSON 스키마 wiki-lint/v1 키·정렬', false, e.message); }

  // ---- 설정 파싱
  const tryCfg = (text) => { try { parseConfig(text); return 'ok'; } catch (e) { return e instanceof ConfigError ? 'config-error' : `other:${e.message}`; } };
  const fenceOpen = '```json wiki-config';
  rec('설정: 펜스 없음 → 설정 오류(exit 2)', tryCfg('# no config\n') === 'config-error');
  rec('설정: 깨진 JSON → 설정 오류(exit 2)', tryCfg(`${fenceOpen}\n{ nope\n\`\`\`\n`) === 'config-error');
  {
    const nested = JSON.parse(JSON.stringify(cfg, (k, v) => (k === '_re' ? undefined : v)));
    delete nested.overviewRules[Object.keys(nested.overviewRules)[0]];
    rec('설정: 중첩 키 누락 → 설정 오류(exit 2) (A3)', tryCfg(`${fenceOpen}\n${JSON.stringify(nested)}\n\`\`\`\n`) === 'config-error');
  }
  rec('설정: 키 누락 → 설정 오류(exit 2)', tryCfg(`${fenceOpen}\n{"version":2}\n\`\`\`\n`) === 'config-error');
  {
    const bad = JSON.parse(JSON.stringify(cfg, (k, v) => (k === '_re' ? undefined : v)));
    bad.sourceMap.ids[L].paths = { [Object.keys(bad.sourceMap.paths)[0]]: 'raw/x.md' };
    rec('설정: paths 재정의 키 부족 → 설정 오류(exit 2)', tryCfg(`${fenceOpen}\n${JSON.stringify(bad)}\n\`\`\`\n`) === 'config-error');
  }
  {
    const bad = JSON.parse(JSON.stringify(cfg, (k, v) => (k === '_re' ? undefined : v)));
    bad.rawBaseline.repos[0] = { path: bad.rawBaseline.repos[0].path };
    rec('설정: rawBaseline.repos 항목 형태 오류 → 설정 오류(exit 2)', tryCfg(`${fenceOpen}\n${JSON.stringify(bad)}\n\`\`\`\n`) === 'config-error');
  }

  // ---- check-skills
  function skillFixture(sub) {
    const dir = path.join(tmpBase, `s${n++}`);
    const fcfg = cfg;
    for (const name of fcfg.skills) {
      const d = path.join(dir, fcfg.skillsDir, name);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: "설명"\n---\n\n질문에 답변하는 절차다. pi 같은 일반 단어와 ingest 단계 설명은 허용된다.\n`);
    }
    fs.mkdirSync(path.dirname(path.join(dir, fcfg.scriptPath)), { recursive: true });
    fs.writeFileSync(path.join(dir, fcfg.scriptPath), 'const x = "문법만";\n');
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# fake\n');
    if (sub) sub(dir);
    return dir;
  }
  const skillPath = (dir, name) => path.join(dir, cfg.skillsDir, name, 'SKILL.md');
  const append = (file, text) => fs.appendFileSync(file, text);
  const cs = (sub) => checkSkills({ root: skillFixture(sub), cfg });
  const skillCases = [
    ['check-skills 양성: 일반 한국어 단어·ingest·pi 오탐 없음', null, (v) => v.length === 0],
    ['check-skills: name이 디렉터리명과 다름', (d) => fs.writeFileSync(skillPath(d, cfg.skills[0]), `---\nname: other\ndescription: "x"\n---\n`), (v) => v.some((x) => x.rule === 'a')],
    ['check-skills: description 누락', (d) => fs.writeFileSync(skillPath(d, cfg.skills[0]), `---\nname: ${cfg.skills[0]}\n---\n`), (v) => v.some((x) => x.rule === 'a')],
    ['check-skills: tag 이름 복제', (d) => append(skillPath(d, cfg.skills[0]), `${tagList[0]}\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: 템플릿 헤딩 줄 복제', (d) => append(skillPath(d, cfg.skills[1]), `## ${cfg.templates[cfg.synthesisType][0]}\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: 따옴표 헤딩 복제', (d) => append(skillPath(d, cfg.skills[1]), `\`${cfg.templates[T1][0]}\`\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: ID 복제', (d) => append(skillPath(d, cfg.skills[2]), `${L}\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: 단어형 ID는 백틱일 때만 위반', (d) => append(skillPath(d, cfg.skills[2]), `\`${ids.find((i) => !/[-\d]/.test(i))}\`\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: 필드 정의 형태 복제', (d) => append(skillPath(d, cfg.skills[2]), `${F.updated}: 값\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: lintCommand 경로 복제', (d) => append(skillPath(d, cfg.skills[0]), `${cfg.lintCommand}\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: 스크립트에 헤딩 리터럴', (d) => fs.writeFileSync(path.join(d, cfg.scriptPath), `const x = "${cfg.templates[T1][0]}";\n`), (v) => v.some((x) => x.rule === 'c')],
    ['check-skills: 스크립트에 tag 이름', (d) => fs.writeFileSync(path.join(d, cfg.scriptPath), `const x = "${tagList[0]}";\n`), (v) => v.some((x) => x.rule === 'c')],
    ['check-skills: SKILL.md에 개념 후보 마커 복제', (d) => append(skillPath(d, cfg.skills[0]), `예: ${candOf('some-slug')}\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: SKILL.md에 미수집 마커 복제', (d) => append(skillPath(d, cfg.skills[1]), `${cfg.pendingMarkerFormat.replace('{id}', L)}\n`), (v) => v.some((x) => x.rule === 'b')],
    ['check-skills: 스크립트에 후보 마커 리터럴', (d) => fs.writeFileSync(path.join(d, cfg.scriptPath), `const x = "${candOf('x-y')}";\n`), (v) => v.some((x) => x.rule === 'c')],
    ['check-skills: AGENTS.md 줄 수 초과', (d) => fs.writeFileSync(path.join(d, 'AGENTS.md'), 'x\n'.repeat(cfg.agentsMdMaxLines + 1)), (v) => v.some((x) => x.rule === 'd')],
  ];
  for (const [name, sub, ok] of skillCases) {
    try { const v = cs(sub); rec(name, ok(v), JSON.stringify(v.slice(0, 2))); } catch (e) { rec(name, false, e.message); }
  }
}

// ---------------------------------------------------------------- CLI

function main(argv) {
  const opts = { json: false, final: false, scope: 'all', selfTest: false, checkSkills: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--final') opts.final = true;
    else if (a === '--self-test') opts.selfTest = true;
    else if (a === '--check-skills') opts.checkSkills = true;
    else if (a === '--scope') {
      const v = argv[++i];
      if (v !== 'ingested') { console.error('--scope 값은 ingested 만 허용한다'); return 2; }
      opts.scope = v;
    } else { console.error(`알 수 없는 인자: ${a}`); return 2; }
  }
  const root = findRoot(process.cwd());
  if (!root) { console.error('AGENTS.md를 찾을 수 없다(저장소 루트에서 실행)'); return 2; }
  try { return runMode(root, opts); }
  catch (e) {
    // 설정 오류와 중첩 키 누락으로 인한 런타임 예외는 lint 결과(1)가 아니라 실행 불가(2)다
    console.error(e instanceof ConfigError ? `설정 오류: ${e.message}` : `실행 오류(설정 형태를 확인): ${e.stack || e}`);
    return 2;
  }
}

function runMode(root, opts) {
  const cfg = parseConfig(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'));
  if (opts.selfTest) return selfTest(cfg) ? 0 : 1;
  if (opts.checkSkills) {
    const v = checkSkills({ root, cfg });
    for (const x of v) console.log(`위반(${x.rule}) ${x.file} ${x.message}`);
    console.log(`check-skills: 위반 ${v.length}건`);
    return v.length ? 1 : 0;
  }
  const rep = runLint({ root, cfg, final: opts.final, scope: opts.scope });
  if (opts.json) console.log(JSON.stringify(rep, null, 2)); else printReport(rep);
  return exitOf(rep);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
