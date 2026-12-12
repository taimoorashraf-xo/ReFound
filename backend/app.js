const path = require('path')
const express = require('express')
const cors = require('cors')

const authRoutes = require('./routes/authRoutes')
const itemRoutes = require('./routes/itemRoutes')
const claimRoutes = require('./routes/claimRoutes')
const adminRoutes = require('./routes/adminRoutes')

const app = express()
const frontendPath = path.join(__dirname, '..', 'frontend')

app.use(cors())
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'ReFound backend is running' })
})

app.use('/api/auth', authRoutes)
app.use('/api/items', itemRoutes)
app.use('/api/claims', claimRoutes)
app.use('/api/admin', adminRoutes)

app.use('/api', (req, res) => {
  res.status(404).json({ status: 'error', message: 'API route not found' })
})

app.use(express.static(frontendPath))

app.use((error, req, res, next) => {
  console.error(error)
  res.status(500).json({ status: 'error', message: 'Internal server error' })
})

module.exports = app
