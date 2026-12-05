import { createContentLoader } from 'vitepress'

export interface ContestPage {
  url: string
  title: string
  type: string
  tags: string[]
  year?: number
  difficulty?: number
  level?: string
  stage?: number
}

declare const data: ContestPage[]
export { data }

export default createContentLoader(['contest/**/*.md', 'roadmap/**/*.md'], {
  transform(raw): ContestPage[] {
    return raw
      .filter(({ frontmatter }) => Boolean(frontmatter?.type))
      .map(({ url, frontmatter }) => ({
        url,
        title: (frontmatter.title as string) ?? url,
        type: frontmatter.type as string,
        tags: Array.isArray(frontmatter.tags) ? (frontmatter.tags as string[]) : [],
        year: frontmatter.year as number | undefined,
        difficulty: frontmatter.difficulty as number | undefined,
        level: frontmatter.level as string | undefined,
        stage: frontmatter.stage as number | undefined,
      }))
      .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title))
  },
})
