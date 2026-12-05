import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import Mermaid from './Mermaid.vue'
import VisitStats from './VisitStats.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('Mermaid', Mermaid)
  },
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'layout-bottom': () => h(VisitStats),
    }),
}
