import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'JQC',
  description: 'Signal-based reactive components for jQuery',
  head: [['link', { rel: 'icon', href: '/favicon.ico' }]],

  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/getting-started' },
      { text: 'API', link: '/api/reactivity' },
      { text: 'Components', link: '/components/overview' },
      { text: 'GitHub', link: 'https://github.com/user/jqc' },
    ],

    sidebar: {
      '/guide/': [
        {
          text: 'Introduction',
          items: [
            { text: 'What is JQC?', link: '/guide/what-is-jqc' },
            { text: 'Why JQC?', link: '/guide/why-jqc' },
            { text: 'jQuery → JQC Migration', link: '/guide/migration' },
            { text: 'Getting Started', link: '/guide/getting-started' },
            { text: 'Your First Component', link: '/guide/first-component' },
          ],
        },
        {
          text: 'Essentials',
          items: [
            { text: 'Reactivity', link: '/guide/reactivity' },
            { text: 'Directives', link: '/guide/directives' },
            { text: 'Expressions', link: '/guide/expressions' },
            { text: 'Events', link: '/guide/events' },
            { text: 'Two-Way Binding', link: '/guide/two-way-binding' },
            { text: 'Conditional & Lists', link: '/guide/conditional-lists' },
          ],
        },
        {
          text: 'Components',
          items: [
            { text: '3-Tier Model', link: '/guide/component-tiers' },
            { text: 'Scopes', link: '/guide/scopes' },
            { text: 'Slots & Templates', link: '/guide/slots' },
            { text: 'Communication', link: '/guide/communication' },
            { text: 'Composables', link: '/guide/composables' },
          ],
        },
        {
          text: 'Advanced',
          items: [
            { text: 'Hooks', link: '/guide/hooks' },
            { text: 'Stores', link: '/guide/stores' },
            { text: 'Async Data', link: '/guide/async' },
            { text: 'Server Rendering', link: '/guide/server-rendering' },
            { text: 'Security', link: '/guide/security' },
            { text: 'Performance', link: '/guide/performance' },
          ],
        },
      ],

      '/api/': [
        {
          text: 'API Reference',
          items: [
            { text: 'Reactivity', link: '/api/reactivity' },
            { text: 'Directives', link: '/api/directives' },
            { text: 'Hooks', link: '/api/hooks' },
            { text: 'Stores', link: '/api/stores' },
            { text: 'Templates', link: '/api/templates' },
            { text: 'Components', link: '/api/components' },
            { text: 'Registry', link: '/api/registry' },
            { text: 'Types', link: '/api/types' },
          ],
        },
      ],

      '/components/': [
        {
          text: 'Components',
          items: [
            { text: 'Overview', link: '/components/overview' },
            { text: 'DataTable', link: '/components/datatable' },
            { text: 'Calendar', link: '/components/calendar' },
            { text: 'Toast', link: '/components/toast' },
          ],
        },
      ],
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/user/jqc' },
    ],

    footer: {
      message: 'Released under the MIT License.',
    },

    search: {
      provider: 'local',
    },
  },
});
