import { Navigate, Route, Routes } from 'react-router-dom';
import { PublicOnly, RequireRole } from './auth/guards';
import { DocumentTitle } from './components/DocumentTitle';
import { ScrollToTop } from './components/ScrollToTop';
import { AdminLayout } from './layouts/AdminLayout';
import { CustomerLayout } from './layouts/CustomerLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { ProfilePage } from './pages/account/ProfilePage';
import { SessionsPage } from './pages/account/SessionsPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminUserDetailPage } from './pages/admin/AdminUserDetailPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AlertsPage } from './pages/admin/AlertsPage';
import { AuditLogsPage } from './pages/admin/AuditLogsPage';
import { ReportsPage } from './pages/admin/ReportsPage';
import { AcceptInvitePage } from './pages/app/AcceptInvitePage';
import { DashboardPage } from './pages/app/DashboardPage';
import { ExpenseDetailPage } from './pages/app/ExpenseDetailPage';
import { GroupReportPage } from './pages/app/GroupReportPage';
import { GroupDetailPage } from './pages/app/group/GroupDetailPage';
import { GroupsPage } from './pages/app/GroupsPage';
import { PeoplePage } from './pages/app/PeoplePage';
import { ActivityPage, BillsPage, DuePage } from './pages/app/MoneyMenus';
import { LandingPage } from './pages/public/LandingPage';
import { AuthPage } from './pages/public/AuthPage';
import { ContactPage } from './pages/public/ContactPage';
import { PrivacyPage, TermsPage } from './pages/public/LegalPages';
import { ForgotPasswordPage, NotFoundPage, ResetPasswordPage, VerifyEmailPage } from './pages/public/TokenPages';

export function App() {
  return (
    <>
      <ScrollToTop />
      <DocumentTitle />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route
            path="/"
            element={
              <PublicOnly showToNewVisitors>
                <LandingPage />
              </PublicOnly>
            }
          />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/contact" element={<ContactPage />} />
        </Route>
        {/* One route element for both paths, so switching tabs animates instead of remounting. */}
        <Route
          element={
            <PublicOnly>
              <AuthPage />
            </PublicOnly>
          }
        >
          <Route path="/login" element={null} />
          <Route path="/register" element={null} />
        </Route>

        <Route
          element={
            <RequireRole role="CUSTOMER">
              <CustomerLayout />
            </RequireRole>
          }
        >
          <Route path="/app" element={<Navigate to="/app/dashboard" replace />} />
          <Route path="/app/dashboard" element={<DashboardPage />} />
          <Route path="/app/groups" element={<GroupsPage />} />
          <Route path="/app/people" element={<PeoplePage />} />
          <Route path="/app/bills" element={<BillsPage />} />
          <Route path="/app/activity" element={<ActivityPage />} />
          <Route path="/app/due" element={<DuePage />} />
          <Route path="/app/trips" element={<Navigate to="/app/groups?kind=TRIP" replace />} />
          <Route path="/app/home" element={<Navigate to="/app/groups?kind=HOME" replace />} />
          <Route path="/app/household" element={<Navigate to="/app/groups?kind=HOME" replace />} />
          <Route path="/app/groups/:groupId" element={<GroupDetailPage />} />
          <Route path="/app/groups/:groupId/expenses/:expenseId" element={<ExpenseDetailPage />} />
          <Route path="/app/groups/:groupId/report" element={<GroupReportPage />} />
          <Route path="/app/profile" element={<ProfilePage />} />
          <Route path="/app/profile/:tab" element={<ProfilePage />} />
          <Route path="/app/security/sessions" element={<Navigate to="/app/profile/security" replace />} />
          <Route path="/invite" element={<AcceptInvitePage />} />
        </Route>

        <Route
          element={
            <RequireRole role="ADMIN">
              <AdminLayout />
            </RequireRole>
          }
        >
          <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/admin/users/:userId" element={<AdminUserDetailPage />} />
          <Route path="/admin/alerts" element={<AlertsPage />} />
          <Route path="/admin/audit-logs" element={<AuditLogsPage />} />
          <Route path="/admin/reports" element={<ReportsPage />} />
          <Route path="/admin/settings" element={<AdminSettingsPage />} />
          <Route path="/admin/profile" element={<ProfilePage />} />
          <Route path="/admin/profile/:tab" element={<ProfilePage />} />
          <Route path="/admin/security/sessions" element={<SessionsPage />} />
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </>
  );
}
