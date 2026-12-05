#!/usr/bin/env node
// 外链体检：扫描 docs 下的 Markdown，检查所有外部链接是否可达。
// 用法：
//   node tools/check_links.mjs            # 检查全部
//   node tools/check_links.mjs roadmap    # 只检查路径包含 roadmap 的文件
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const ROOT = process.cwd()
const DOCS = join(ROOT, 'docs')
const FILTER = process.argv[2] ?? ''
const CONCURRENCY = 5
const TIMEOUT_MS = 15000
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

const URL_RE = /https?:\/\/[^\s<>()"'\]]+/g
const SKIP_HOSTS = ['localhost', '127.0.0.1', 'tmr370458.github.io']

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) out.push(...walk(full))
    else if (name.endsWith('.md')) out.push(full)
  }
  return out
}

function collect() {
  const map = new Map()
  for (const file of walk(DOCS)) {
    const rel = relative(ROOT, file)
    if (FILTER && !rel.includes(FILTER)) continue
    const text = readFileSync(file, 'utf8')
    for (const raw of text.match(URL_RE) ?? []) {
      const url = raw.replace(/[.,;:！，。；]+$/, '')
      let host
      try {
        host = new URL(url).hostname
      } catch {
        continue
      }
      if (SKIP_HOSTS.some((h) => host === h || host.endsWith('.' + h))) continue
      if (!map.has(url)) map.set(url, [])
      const files = map.get(url)
      if (!files.includes(rel)) files.push(rel)
    }
  }
  return map
}

const GH_REPO_RE = /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/?$/

async function check(url) {
  // GitHub 网页端常被代理拦截或限流，仓库链接改走 API 判定是否存在。
  const gh = url.match(GH_REPO_RE)
  if (gh) {
    try {
      const res = await fetch(`https://api.github.com/repos/${gh[1]}/${gh[2]}`, {
        headers: { 'user-agent': UA, accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (res.ok) return { ok: true, status: 'gh-api' }
      if (res.status === 404) return { ok: false, status: 404 }
      return { ok: true, warn: true, status: res.status }
    } catch {
      return { ok: true, warn: true, status: 'gh-api-timeout' }
    }
  }

  // 部分站点会拦截非浏览器 UA 或按地域返回 5xx，403/429/5xx 视为「需人工确认」而非失效。
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'user-agent': UA, accept: 'text/html,*/*' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (res.status < 400) return { ok: true, status: res.status }
      if (res.status === 403 || res.status === 429) return { ok: true, warn: true, status: res.status }
      if (res.status >= 500) return { ok: true, warn: true, status: res.status }
      return { ok: false, status: res.status }
    } catch (err) {
      if (attempt === 0) continue
      return { ok: true, warn: true, status: err?.name === 'TimeoutError' ? 'TIMEOUT' : 'ERROR' }
    }
  }
  return { ok: true, warn: true, status: 'ERROR' }
}

async function main() {
  const map = collect()
  const entries = [...map.entries()]
  console.log(`扫描到 ${entries.length} 个不同外链${FILTER ? `（过滤：${FILTER}）` : ''}\n`)

  const results = []
  let cursor = 0
  async function worker() {
    while (cursor < entries.length) {
      const [url, files] = entries[cursor++]
      const r = await check(url)
      results.push({ url, files, ...r })
      const mark = r.ok ? (r.warn ? '⚠️' : '✅') : '❌'
      console.log(`${mark} ${r.status} ${url}`)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))

  const bad = results.filter((r) => !r.ok)
  console.log('\n' + '='.repeat(60))
  console.log(`合计 ${results.length}，正常 ${results.length - bad.length}，异常 ${bad.length}`)
  if (bad.length) {
    console.log('\n需要处理的链接：')
    for (const r of bad) {
      console.log(`\n[${r.status}] ${r.url}`)
      for (const f of r.files) console.log(`   - ${f.split(sep).join('/')}`)
    }
    process.exitCode = 1
  }
}

main()
