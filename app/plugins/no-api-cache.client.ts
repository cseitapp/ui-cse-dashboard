import axios from "axios";
import { useAuthUser } from '~~/composables/useAuth';

// Stop the browser from reusing old dashboard data responses.
// The `_ts` param makes every URL unique.
export default defineNuxtPlugin((nuxtApp) => {
  const user = useAuthUser();
  axios.interceptors.request.use((config) => {
    const method = (config.method || "get").toLowerCase();
    if (method === "get" && String(config.url || "").startsWith("/api/data/")) {
      config.params = { ...(config.params || {}), _ts: Date.now() };
    }
    return config;
  });
  axios.interceptors.response.use(response => response, async error => {
    const url = String(error.config?.url || '');
    if (error.response?.status === 401 && url.startsWith('/api/') && url !== '/api/login') {
      user.value = null;
      localStorage.removeItem('menu');
      localStorage.removeItem('currentMenu');
      await nuxtApp.runWithContext(() => navigateTo('/login'));
    }
    return Promise.reject(error);
  });
});
