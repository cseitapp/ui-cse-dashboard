import vuetify, { transformAssetUrls } from 'vite-plugin-vuetify'
export default defineNuxtConfig({
  modules: [
    "@nuxt/icon",
  ],
  //...
  build: {
    transpile: ['vuetify'],
  },
  imports: {
    dirs: ["composables"],
  },
  vite: {
    plugins: [
      vuetify({ autoImport: true }),
    ],
    vue: {
      template: {
        transformAssetUrls,
      },
    },
  },
  icon: {
    serverBundle: {
      collections: ['mdi', 'lucide'],
    },
  },

  runtimeConfig: {
    projectCenterPath: process.env.API_URL,
    projectCenterApiKey: process.env.KEY_HEADER,
    projectID: process.env.PROJECT_ID,
    authCookieName: process.env.TOKEN || 'dashboard',
    authSessionLifetime: process.env.AUTH_SESSION_LIFETIME || '15552000',
    // Backend API URL (can be HTTP)
    VITE_URL_PATH_TICKET: process.env.VITE_URL_PATH_TICKET,

    // Public (frontend can read if needed)
    public: {
      VITE_URL_PATH_TICKET: process.env.VITE_URL_PATH_TICKET,
    },
  },
  compatibilityDate: '2025-07-15',
  nitro: {
    storage: { auth: { driver: 'memory' } },
    devStorage: { auth: { driver: 'memory' } },
  },
  css: ['~~/assets/css/main.css'],
  app: {
    baseURL: '/',
    head: {
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Noto+Serif+Lao&display=swap' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+Lao:wght@500&family=Noto+Serif+Lao:wght@100..900&display=swap' },
        { rel: 'icon', type: 'image/png', href: '/logo.png' },

      ]
    }
  },

})
