import { fetchUser } from '~~/composables/useAuth'

export default defineNuxtRouteMiddleware(async (to) => {
  const res = await fetchUser(useNuxtApp().ssrContext?.event)
  if (!res.valid && to.path !== '/login') return navigateTo('/login')
  if (res.valid && to.path === '/login') return navigateTo(res.data.ROLE_CODE === 'GENERAL' ? '/unknown' : '/')
})
