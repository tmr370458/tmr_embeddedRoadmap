import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import Mermaid from './Mermaid.vue'
import MockInterview from './MockInterview.vue'
import VisitStats from './VisitStats.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('Mermaid', Mermaid)
    app.component('MockInterview', MockInterview)
  },
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'layout-bottom': () => h(VisitStats),
    }),
}
