// frontend/js/app.js
// Shared UI behaviour for every page: session-aware navigation, page guards,
// logout, toasts, formatting helpers, item cards, and pagination.
//
// Page scripts use the helpers exposed on window.RefoundUI.

(function () {
  const RefoundApi = window.RefoundApi

  if (!RefoundApi) {
    console.error('api.js must be loaded before app.js')
    return
  }

  function currentPageWithQuery() {
    return `${window.location.pathname.split('/').pop() || 'index.html'}${window.location.search}`
  }

  function loginUrl() {
    return `login.html?next=${encodeURIComponent(currentPageWithQuery())}`
  }

  function enforcePageAccess() {
    const body = document.body
    if (!body) return true

    const needsAuth = body.hasAttribute('data-require-auth')
    const requiredRole = body.getAttribute('data-require-role')
    const session = RefoundApi.getSession()

    if (needsAuth && !session) {
      window.location.replace(loginUrl())
      return false
    }

    if (requiredRole && (!session || session.user.role !== requiredRole)) {
      window.location.replace('dashboard.html?denied=1')
      return false
    }

    return true
  }

  const pageAllowed = enforcePageAccess()

  document.addEventListener('DOMContentLoaded', () => {
    if (!pageAllowed) return

    setupNavigation()
    setActiveNavLink()
    setFooterYear()
    setupNavToggle()
    setupLogout()
    setupSessionExpiry()
    checkBackendHealth()
    loadRecentItems()
  })

  // -------------------------------------------------------------------------
  // Navigation and session
  // -------------------------------------------------------------------------

  function setupNavigation() {
    const session = RefoundApi.getSession()
    const user = session ? session.user : null

    document.querySelectorAll('[data-guest-only]').forEach((element) => {
      element.hidden = Boolean(user)
    })
    document.querySelectorAll('[data-auth-only]').forEach((element) => {
      element.hidden = !user
    })
    document.querySelectorAll('[data-admin-only]').forEach((element) => {
      element.hidden = !user || user.role !== 'admin'
    })

    document.querySelectorAll('[data-nav-user]').forEach((element) => {
      element.hidden = !user
      if (user) {
        element.innerHTML = `<span class="nav-user-name">${escapeHtml(user.name)}</span><span class="badge badge-role-${escapeHtml(
          user.role
        )}">${escapeHtml(user.role)}</span>`
      }
    })

    document.querySelectorAll('[data-logout]').forEach((button) => {
      button.hidden = !user
    })
  }

  function setupLogout() {
    document.querySelectorAll('[data-logout]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true
        try {
          await RefoundApi.auth.logout()
        } catch {
          // The token is stateless; clear it locally even if the call fails.
        } finally {
          RefoundApi.clearSession()
          window.location.href = 'index.html'
        }
      })
    })
  }

  function setupSessionExpiry() {
    window.addEventListener('refound:session-expired', () => {
      if (/login\.html|register\.html/.test(window.location.pathname)) return
      toast('Your session expired. Please log in again.', 'error')
      window.setTimeout(() => {
        window.location.href = loginUrl()
      }, 800)
    })
  }

  function setActiveNavLink() {
    const currentPage = window.location.pathname.split('/').pop() || 'index.html'

    document.querySelectorAll('[data-nav-link]').forEach((link) => {
      if (link.getAttribute('href') === currentPage) {
        link.classList.add('is-active')
        link.setAttribute('aria-current', 'page')
      }
    })
  }

  function setFooterYear() {
    document.querySelectorAll('[data-current-year]').forEach((element) => {
      element.textContent = new Date().getFullYear()
    })
  }

  function setupNavToggle() {
    const toggle = document.querySelector('[data-nav-toggle]')
    const links = document.querySelector('[data-nav-links]')

    if (!toggle || !links) return

    toggle.addEventListener('click', () => {
      const isOpen = links.classList.toggle('is-open')
      toggle.setAttribute('aria-expanded', String(isOpen))
    })
  }

  async function checkBackendHealth() {
    const badge = document.querySelector('[data-health-status]')
    if (!badge) return

    try {
      const health = await RefoundApi.request('/health', { auth: false })
      const isOnline = health && health.status === 'ok'
      badge.textContent = isOnline
        ? `Backend online (${health.database || 'database'})`
        : 'Backend unavailable'
      badge.dataset.state = isOnline ? 'online' : 'offline'
    } catch {
      badge.textContent = 'Backend offline'
      badge.dataset.state = 'offline'
    }
  }

  // -------------------------------------------------------------------------
  // Landing page: recent found items
  // -------------------------------------------------------------------------

  async function loadRecentItems() {
    const container = document.querySelector('[data-recent-items]')
    if (!container) return

    try {
      const response = await RefoundApi.items.list({
        type: 'found',
        status: 'active',
        limit: 3,
      })
      container.innerHTML = response.data.length
        ? response.data.map(renderItemCard).join('')
        : '<p class="empty-state">No found items are listed yet.</p>'
    } catch (error) {
      container.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`
    }
  }

  // -------------------------------------------------------------------------
  // Formatting and shared HTML
  // -------------------------------------------------------------------------

  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value).replace(
      /[&<>"']/g,
      (character) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[character]
    )
  }

  function formatDate(value) {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return '-'
    return date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  }

  function formatDateTime(value) {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return '-'
    return `${formatDate(date)}, ${date.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    })}`
  }

  const CATEGORY_LABELS = {
    electronics: 'Electronics',
    documents: 'Documents',
    keys: 'Keys',
    bags: 'Bags',
    other: 'Other',
  }

  function categoryLabel(category) {
    return CATEGORY_LABELS[category] || category
  }

  function statusBadge(status) {
    const safe = escapeHtml(status)
    return `<span class="badge badge-${safe}">${safe}</span>`
  }

  function typeBadge(type) {
    const safe = escapeHtml(type)
    return `<span class="badge badge-type-${safe}">${safe}</span>`
  }

  function renderItemCard(item) {
    const media = item.imageUrl
      ? `<img class="item-image" src="${escapeHtml(item.imageUrl)}" alt="" loading="lazy" onerror="this.remove()" />`
      : `<span class="item-initial">${escapeHtml((item.itemName || '?').charAt(0).toUpperCase())}</span>`

    return `
      <article class="item-card">
        <a class="item-card-link" href="item-details.html?id=${encodeURIComponent(item._id)}">
          <div class="item-media">${media}</div>
          <div class="item-body">
            <div class="badge-row">
              ${typeBadge(item.type)}
              ${statusBadge(item.status)}
            </div>
            <h3>${escapeHtml(item.itemName)}</h3>
            <p class="item-meta">${escapeHtml(categoryLabel(item.category))} &middot; ${escapeHtml(
      item.location
    )}</p>
            <p class="item-date">Reported ${formatDate(item.date)}</p>
          </div>
        </a>
      </article>
    `
  }

  // -------------------------------------------------------------------------
  // Notifications and form feedback
  // -------------------------------------------------------------------------

  function toast(message, type = 'info') {
    let stack = document.getElementById('toast-stack')

    if (!stack) {
      stack = document.createElement('div')
      stack.id = 'toast-stack'
      stack.className = 'toast-stack'
      stack.setAttribute('aria-live', 'polite')
      document.body.appendChild(stack)
    }

    const element = document.createElement('div')
    element.className = `toast toast-${type}`
    element.textContent = message
    stack.appendChild(element)

    window.setTimeout(() => {
      element.classList.add('is-hiding')
      window.setTimeout(() => element.remove(), 250)
    }, 4200)
  }

  function showFormMessage(element, message, type = 'error') {
    if (!element) return
    element.textContent = message || ''
    element.className = `form-message is-${type}`
    element.hidden = !message
  }

  function setBusy(button, busy, busyText = 'Working...') {
    if (!button) return

    if (busy) {
      button.dataset.originalText = button.textContent
      button.disabled = true
      button.textContent = busyText
    } else {
      button.disabled = false
      if (button.dataset.originalText) {
        button.textContent = button.dataset.originalText
        delete button.dataset.originalText
      }
    }
  }

  function emptyState(container, title, text, actionHtml = '') {
    container.innerHTML = `
      <div class="empty-state">
        <strong>${escapeHtml(title)}</strong>
        <p>${escapeHtml(text)}</p>
        ${actionHtml}
      </div>
    `
  }

  // -------------------------------------------------------------------------
  // Pagination
  // -------------------------------------------------------------------------

  function renderPagination(container, pagination, onPage) {
    if (!container) return

    if (!pagination || pagination.totalPages <= 1) {
      container.innerHTML = ''
      return
    }

    container.innerHTML = `
      <button class="page-btn" type="button" data-page="prev" ${
        pagination.hasPrevPage ? '' : 'disabled'
      }>&larr; Previous</button>
      <span class="page-info">Page ${pagination.page} of ${pagination.totalPages}</span>
      <button class="page-btn" type="button" data-page="next" ${
        pagination.hasNextPage ? '' : 'disabled'
      }>Next &rarr;</button>
    `

    container.querySelectorAll('[data-page]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = button.dataset.page === 'next' ? pagination.page + 1 : pagination.page - 1
        onPage(target)
      })
    })
  }

  window.RefoundUI = {
    escapeHtml,
    formatDate,
    formatDateTime,
    categoryLabel,
    statusBadge,
    typeBadge,
    renderItemCard,
    toast,
    showFormMessage,
    setBusy,
    emptyState,
    renderPagination,
    loginUrl,
  }
})()
