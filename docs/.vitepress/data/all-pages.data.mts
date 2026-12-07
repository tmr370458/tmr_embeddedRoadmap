import { createContentLoader } from 'vitepress'

export interface SitePage {
  url: string
  title: string
  description: string
  section: string
  type: string
  stage?: number
  level?: string
  tags: string[]
}

declare const data: SitePage[]
export { data }

export default createContentLoader('**/*.md', {
  transform(raw): SitePage[] {
    return raw
      .filter(({ url, frontmatter }) => {
        if (url === '/' || url.startsWith('/404')) return false
        if (frontmatter?.layout === 'home') return false
        return Boolean(frontmatter?.title)
      })
      .map(({ url, frontmatter }) => {
        const section = url.split('/').filter(Boolean)[0] ?? 'start'
        return {
          url,
          title: (frontmatter.title as string) ?? url,
          description: (frontmatter.description as string) ?? '',
          section,
          type: (frontmatter.type as string) ?? '',
          stage: frontmatter.stage as number | undefined,
          level: (frontmatter.level as string | undefined)?.toString(),
          tags: Array.isArray(frontmatter.tags) ? (frontmatter.tags as string[]) : [],
        }
      })
      .sort((a, b) => {
        if (a.section !== b.section) return a.section.localeCompare(b.section)
        if ((a.stage ?? 9) !== (b.stage ?? 9)) return (a.stage ?? 9) - (b.stage ?? 9)
        return a.url.localeCompare(b.url, 'zh')
      })
  },
})
