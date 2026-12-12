// frontend/js/auth.js
// Login and registration forms. Stores the JWT session returned by the API and
// redirects to the requested page.

(function () {
  const { auth } = window.RefoundApi
  const UI = window.RefoundUI

  document.addEventListener('DOMContentLoaded', () => {
    if (window.RefoundApi.isLoggedIn()) {
      window.location.replace('dashboard.html')
      return
    }

    const loginForm = document.getElementById('login-form')
    if (loginForm) setupLogin(loginForm)

    const registerForm = document.getElementById('register-form')
    if (registerForm) setupRegister(registerForm)
  })

  function nextUrl() {
    const next = new URLSearchParams(window.location.search).get('next')
    if (next && !next.startsWith('http') && !next.startsWith('//')) {
      return next
    }
    return 'dashboard.html'
  }

  function fieldMessage(error) {
    if (error.details && Array.isArray(error.details.fields)) {
      return error.details.fields.map((entry) => entry.message).join('. ')
    }
    return error.message
  }

  function setupLogin(form) {
    const message = form.querySelector('[data-form-message]')
    const submit = form.querySelector('button[type="submit"]')

    form.addEventListener('submit', async (event) => {
      event.preventDefault()
      UI.showFormMessage(message, '')

      const email = form.email.value.trim()
      const password = form.password.value

      if (!email || !password) {
        UI.showFormMessage(message, 'Enter your email and password.')
        return
      }

      UI.setBusy(submit, true, 'Logging in...')

      try {
        const response = await auth.login({ email, password })
        window.RefoundApi.setSession(response.data)
        UI.toast(`Welcome back, ${response.data.user.name}`, 'success')
        window.location.href = nextUrl()
      } catch (error) {
        UI.showFormMessage(message, fieldMessage(error))
      } finally {
        UI.setBusy(submit, false)
      }
    })
  }

  function setupRegister(form) {
    const message = form.querySelector('[data-form-message]')
    const submit = form.querySelector('button[type="submit"]')

    form.addEventListener('submit', async (event) => {
      event.preventDefault()
      UI.showFormMessage(message, '')

      const name = form.name.value.trim()
      const email = form.email.value.trim()
      const password = form.password.value
      const confirmPassword = form.confirmPassword.value

      if (name.length < 2) {
        UI.showFormMessage(message, 'Enter your full name.')
        return
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        UI.showFormMessage(message, 'Enter a valid email address.')
        return
      }
      if (password.length < 8) {
        UI.showFormMessage(message, 'Password must be at least 8 characters.')
        return
      }
      if (password !== confirmPassword) {
        UI.showFormMessage(message, 'The two passwords do not match.')
        return
      }

      UI.setBusy(submit, true, 'Creating account...')

      try {
        const response = await auth.register({ name, email, password })
        window.RefoundApi.setSession(response.data)
        UI.toast('Account created. Welcome to ReFound!', 'success')
        window.location.href = 'dashboard.html'
      } catch (error) {
        UI.showFormMessage(message, fieldMessage(error))
        if (error.code === 'EMAIL_TAKEN') {
          UI.showFormMessage(
            message,
            'An account with this email already exists. Try logging in instead.'
          )
        }
      } finally {
        UI.setBusy(submit, false)
      }
    })
  }
})()
