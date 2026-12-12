// app.js - shared UI behavior used on every page.

document.addEventListener('DOMContentLoaded', () => {
  setActiveNavLink()
  setFooterYear()
  setupNavToggle()
  setupPlaceholderForms()
  checkBackendHealth()
})

function setActiveNavLink() {
  const currentPage = window.location.pathname.split('/').pop() || 'index.html'

  document.querySelectorAll('[data-nav-link]').forEach((link) => {
    if (link.getAttribute('href') === currentPage) {
      link.classList.add('is-active')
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

function setupPlaceholderForms() {
  document.querySelectorAll('[data-placeholder-form]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      showNotice(form, 'This feature will be implemented in a later step.')
    })
  })
}

function showNotice(form, message) {
  let notice = form.querySelector('[data-form-notice]')

  if (!notice) {
    notice = document.createElement('p')
    notice.className = 'form-note'
    notice.setAttribute('data-form-notice', '')
    form.appendChild(notice)
  }

  notice.textContent = message
}

async function checkBackendHealth() {
  const badge = document.querySelector('[data-health-status]')
  if (!badge || !window.RefoundApi) return

  try {
    const health = await window.RefoundApi.request('/health')
    const isOnline = health && health.status === 'ok'
    badge.textContent = isOnline ? 'Backend online' : 'Backend unavailable'
    badge.dataset.state = isOnline ? 'online' : 'offline'
  } catch {
    badge.textContent = 'Backend offline'
    badge.dataset.state = 'offline'
  }
}
