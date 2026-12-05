# 当 git push 被网络阻断（TLS handshake EOF）时，用 GitHub REST API 提交。
# 覆盖范围：本地 HEAD 相对 HEAD^ 的全部改动（含新增与删除）。
#
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File tools/api_commit.ps1 [-Parent <sha>]
param(
  [string]$Repo = 'tmr370458/tmr_embeddedRoadmap',
  [string]$Branch = 'master',
  # 远程当前 HEAD；默认取 git 的 HEAD^（前提是本地与远程已对齐）
  [string]$Parent = ''
)

$ErrorActionPreference = 'Stop'

$cred = "protocol=https`nhost=github.com`n`n" | git credential fill 2>$null
$token = ($cred | Where-Object { $_ -match '^password=' }) -replace '^password=', ''
if (-not $token) { throw 'no git credential found' }

$headers = @{
  Authorization          = "token $token"
  Accept                 = 'application/vnd.github+json'
  'User-Agent'           = 'codex-api-commit'
  'X-GitHub-Api-Version' = '2022-11-28'
}
$api = "https://api.github.com/repos/$Repo"

function Invoke-GH($method, $uri, $body) {
  $req = @{ Method = $method; Uri = $uri; Headers = $headers; TimeoutSec = 60 }
  if ($null -ne $body) {
    # 必须显式编码成 UTF-8 字节，否则中文提交说明在 PS 5.1 下会变成乱码被拒。
    $json = $body | ConvertTo-Json -Depth 10 -Compress
    $req.Body = [Text.Encoding]::UTF8.GetBytes($json)
    $req.ContentType = 'application/json; charset=utf-8'
  }
  try {
    Invoke-RestMethod @req
  } catch {
    $resp = $_.Exception.Response
    if ($resp) {
      $reader = New-Object IO.StreamReader($resp.GetResponseStream())
      throw "$method $uri failed: $($reader.ReadToEnd())"
    }
    throw
  }
}

$ref = Invoke-GH GET "$api/git/ref/heads/$Branch" $null
$remoteSha = $ref.object.sha
if (-not $Parent) { $Parent = $remoteSha }
$remoteTree = (Invoke-GH GET "$api/git/commits/$remoteSha" $null).tree.sha

$localSha = (git rev-parse HEAD).Trim()
$localParent = (git rev-parse "$localSha^").Trim()
if ($localParent -ne $Parent) {
  throw "本地父提交 $localParent 与远程 $Parent 不一致，先对齐再提交"
}

$message = ((git log -1 --format=%B $localSha) -join "`n").Trim()

# 取 HEAD^ 到 HEAD 的改动；R 开头表示重命名，取新路径
$changes = git diff --name-status $Parent $localSha
$entries = @()
foreach ($line in $changes) {
  if (-not $line.Trim()) { continue }
  $parts = $line -split "`t"
  $status = $parts[0]
  $path = $parts[-1]

  if ($status -eq 'D') {
    $entries += @{ path = $path; mode = '100644'; type = 'blob'; sha = $null }
    Write-Output "deleted $path"
    continue
  }

  $full = Join-Path (Get-Location) $path
  $bytes = [IO.File]::ReadAllBytes($full)
  $blob = Invoke-GH POST "$api/git/blobs" @{
    content = [Convert]::ToBase64String($bytes)
    encoding = 'base64'
  }
  $mode = if ($path -match '\.(sh|py)$' -or $path -match '^tools/.*\.(sh|py)$') { '100755' } else { '100644' }
  $entries += @{ path = $path; mode = $mode; type = 'blob'; sha = $blob.sha }
  Write-Output "uploaded $path"
}

$tree = Invoke-GH POST "$api/git/trees" @{
  base_tree = $remoteTree
  tree      = $entries
}
$commit = Invoke-GH POST "$api/git/commits" @{
  message = $message
  tree    = $tree.sha
  parents = @($remoteSha)
}
Invoke-GH PATCH "$api/git/refs/heads/$Branch" @{ sha = $commit.sha } | Out-Null

Write-Output "committed $($commit.sha)"
Write-Output "local head $localSha (内容一致，SHA 不同，之后按需对齐)"
