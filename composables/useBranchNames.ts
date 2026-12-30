import axios from 'axios'
import { computed, onMounted, ref } from 'vue'

export function branchCodeKey(code: unknown) {
  const value = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (['NP', 'NPC', 'NPS'].includes(value)) return 'NP'
  return value === 'NNG3A' ? 'NGG3A' : value
}

// Each page obtains its directory using the current authenticated session.
export function useBranchNames() {
  const branches = ref<any[]>([])
  const byCode = computed(() => new Map(branches.value.map(branch => [branchCodeKey(branch.BR_CODE), branch])))

  function branchName(code: unknown, fallback?: any) {
    const branch = byCode.value.get(branchCodeKey(code))
    return String(branch?.BR_NAME || branch?.BR_NAME_EN || fallback?.BR_NAME || fallback?.BR_NAME_EN || code || '-').trim()
  }

  const branchOptions = computed(() => branches.value.map(branch => ({
    ...branch, displayName: branchName(branch.BR_CODE, branch),
  })))

  onMounted(async () => {
    try {
      const response = await axios.get('/api/branch')
      if (response.data?.ERROR_CODE === '00' && Array.isArray(response.data.DATA)) {
        branches.value = response.data.DATA
      }
    } catch (error: any) {
      console.error('Unable to load branch names:', error?.message)
    }
  })

  return { branches, branchOptions, branchName }
}
