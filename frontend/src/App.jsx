import { BrowserRouter, Routes, Route } from 'react-router-dom'
import LandingPage from './pages/LandingPage.jsx'
import Login from './pages/auth/Login.jsx'
import Register from './pages/auth/Register.jsx'
import StudentDashboard from './pages/student/StudentDashboard.jsx'
import AdminDashboard from './pages/admin/AdminDashboard.jsx'
import ItemsPage from './pages/student/ItemsPage.jsx'
import ReportItem from './pages/student/ReportItem.jsx'
import ItemDetails from './pages/student/ItemDetails.jsx'
import MyClaims from './pages/student/MyClaims.jsx'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/dashboard" element={<StudentDashboard />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/items" element={<ItemsPage />} />
        <Route path="/items/:id" element={<ItemDetails />} />
        <Route path="/report" element={<ReportItem />} />
        <Route path="/claims" element={<MyClaims />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
