// frontend/js/api.js
// Every browser request to the ReFound backend goes through this file.
//
// It owns the API base URL, the JWT session in localStorage, and a single
// request() function that:
//   - sends the Authorization header when a session exists
//   - parses JSON errors into ApiError objects
//   - clears an expired session and tells the app to redirect to login
//
// Page scripts use window.RefoundApi.auth / items / claims / admin.

(function () {
  const servedByBackend = /:(5000)$/.test(window.location.host)
  const API_BASE_URL =
    window.REFOUND_API_URL ||
    (servedByBackend ? `${window.location.origin}/api` : 'http://localhost:5000/api')

  const SESSION_KEY = 'refound.session'

  class ApiError extends Error {
    constructor(message, status = 0, code = 'ERROR', details = undefined) {
      super(message)
      this.name = 'ApiError'
      this.status = status
      this.code = code
      this.details = details
    }
  }

  function readSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY)
      if (!raw) return null
      const session = JSON.parse(raw)
      if (!session || !session.token || !session.user) return null
      return session
    } catch {
      return null
    }
  }

  function saveSession(session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY)
  }

  function getToken() {
    const session = readSession()
    return session ? session.token : null
  }

  function getUser() {
    const session = readSession()
    return session ? session.user : null
  }

  function isLoggedIn() {
    return Boolean(getToken())
  }

  function isAdmin() {
    const user = getUser()
    return Boolean(user && user.role === 'admin')
  }

  function buildQuery(query) {
    if (!query) return ''
    const params = new URLSearchParams()
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        params.append(key, value)
      }
    })
    const text = params.toString()
    return text ? `?${text}` : ''
  }

  async function request(path, options = {}) {
    const {
      method = 'GET',
      body,
      auth = true,
      query,
    } = options

    const token = getToken()
    const headers = { Accept: 'application/json' }

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    if (auth && token) {
      headers.Authorization = `Bearer ${token}`
    }

    let response
    try {
      response = await fetch(`${API_BASE_URL}${path}${buildQuery(query)}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch {
      throw new ApiError(
        'Cannot reach the ReFound server. Make sure the backend is running on port 5000.',
        0,
        'NETWORK_ERROR'
      )
    }

    if (response.status === 204) {
      return null
    }

    const text = await response.text()
    let data = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = null
    }

    if (!response.ok) {
      if (response.status === 401 && auth && token) {
        clearSession()
        window.dispatchEvent(new CustomEvent('refound:session-expired'))
      }

      throw new ApiError(
        (data && data.message) || `Request failed (${response.status})`,
        response.status,
        (data && data.code) || 'HTTP_ERROR',
        data && data.details
      )
    }

    return data
  }

  const auth = {
    register: (payload) =>
      request('/auth/register', { method: 'POST', body: payload, auth: false }),
    login: (payload) =>
      request('/auth/login', { method: 'POST', body: payload, auth: false }),
    me: () => request('/auth/me'),
    logout: () => request('/auth/logout', { method: 'POST' }),
  }

  const items = {
    list: (query) => request('/items', { query }),
    mine: (query) => request('/items/mine', { query }),
    get: (id) => request(`/items/${encodeURIComponent(id)}`),
    create: (payload) => request('/items', { method: 'POST', body: payload }),
    update: (id, payload) =>
      request(`/items/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  }

  const claims = {
    create: (payload) => request('/claims', { method: 'POST', body: payload }),
    mine: (query) => request('/claims/mine', { query }),
    get: (id) => request(`/claims/${encodeURIComponent(id)}`),
    cancel: (id) => request(`/claims/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  }

  const admin = {
    stats: () => request('/admin/stats'),
    reports: (query) => request('/admin/reports', { query }),
    setReportStatus: (id, status) =>
      request(`/admin/reports/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: { status },
      }),
    deleteReport: (id) =>
      request(`/admin/reports/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    claims: (query) => request('/admin/claims', { query }),
    approveClaim: (id) =>
      request(`/admin/claims/${encodeURIComponent(id)}/approve`, { method: 'PATCH' }),
    rejectClaim: (id) =>
      request(`/admin/claims/${encodeURIComponent(id)}/reject`, { method: 'PATCH' }),
    users: (query) => request('/admin/users', { query }),
  }

  window.RefoundApi = {
    baseUrl: API_BASE_URL,
    ApiError,
    request,
    auth,
    items,
    claims,
    admin,
    getSession: readSession,
    setSession: saveSession,
    clearSession,
    getToken,
    getUser,
    isLoggedIn,
    isAdmin,
  }
})()
