import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import AppLayout from '../layouts/AppLayout.jsx';
import AuthLayout from '../layouts/AuthLayout.jsx';
import TeacherAssignmentPage from '../pages/assignments/TeacherAssignmentPage.jsx';
import ForbiddenPage from '../pages/auth/ForbiddenPage.jsx';
import ForgotRequestPage from '../pages/auth/ForgotRequestPage.jsx';
import LoginPage from '../pages/auth/LoginPage.jsx';
import QuickLoginPage from '../pages/auth/QuickLoginPage.jsx';
import RegisterPage from '../pages/auth/RegisterPage.jsx';
import ResetCodePage from '../pages/auth/ResetCodePage.jsx';
import ResetPasswordPage from '../pages/auth/ResetPasswordPage.jsx';
import CalendarPage from '../pages/calendar/CalendarPage.jsx';
import SettingsPage from '../pages/settings/SettingsPage.jsx';
import MyClassPage from '../pages/classes/MyClassPage.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';
import ClassListPage from '../pages/classes/ClassListPage.jsx';
import SectionManagerPage from '../pages/classes/SectionManagerPage.jsx';
import DashboardPage from '../pages/dashboard/DashboardPage.jsx';
import FileBrowserPage from '../pages/files/FileBrowserPage.jsx';
import ClassworkEditorPage from '../pages/files/ClassworkEditorPage.jsx';
import TaskDetailPage from '../pages/files/TaskDetailPage.jsx';
import AttendancePage from '../pages/attendance/AttendancePage.jsx';
import TaskSubmissionsPage from '../pages/files/TaskSubmissionsPage.jsx';
import ApprovalCenterPage from '../pages/admin/ApprovalCenterPage.jsx';
import MarksEntryPage from '../pages/marks/MarksEntryPage.jsx';
import MarksOverviewPage from '../pages/marks/MarksOverviewPage.jsx';
import PerformancePage from '../pages/marks/PerformancePage.jsx';
import ReportCardPage from '../pages/marks/ReportCardPage.jsx';
import RolloverPage from '../pages/classes/RolloverPage.jsx';
import LeavePage from '../pages/timetable/LeavePage.jsx';
import TimetablePage from '../pages/timetable/TimetablePage.jsx';
import StudentMarksPage from '../pages/marks/StudentMarksPage.jsx';
import NoticeEditorPage from '../pages/notices/NoticeEditorPage.jsx';
import NoticeListPage from '../pages/notices/NoticeListPage.jsx';
import PermissionsPage from '../pages/permissions/PermissionsPage.jsx';
import SubjectManagerPage from '../pages/subjects/SubjectManagerPage.jsx';
import ImportUsersPage from '../pages/users/ImportUsersPage.jsx';
import UserListPage from '../pages/users/UserListPage.jsx';
import ProtectedRoute from './ProtectedRoute.jsx';
import RoleRoute from './RoleRoute.jsx';

function MarksRoute() {
  const { user } = useAuth();
  if (user?.role === 'STUDENT') return <StudentMarksPage />;
  // The principal and admin start from every student's totals; the exam page is one tab away.
  if (user?.role === 'PRINCIPAL' || user?.role === 'ADMIN') return <MarksOverviewPage />;
  return <MarksEntryPage />;
}

export default function AppRoutes() {
  const { status } = useAuth();

  return (
    <Routes>
      {/* Unauthenticated routes. LoginPage/RegisterPage currently render their
          own full <main className="auth-page"> markup, so they are not nested
          under AuthLayout yet - see the note in AuthLayout.jsx. */}
      <Route path="/login" element={status === 'authenticated' ? <Navigate to="/app" replace /> : <LoginPage />} />
      <Route path="/quick" element={<QuickLoginPage />} />
      <Route path="/register" element={status === 'authenticated' ? <Navigate to="/app" replace /> : <RegisterPage />} />

      {/* A route that genuinely has no page of its own yet, so it's a clean
          demonstration of AuthLayout actually being wired into routing. */}
      <Route element={<AuthLayout />}>
        <Route path="/forbidden" element={<ForbiddenPage />} />
        <Route path="/forgot-password" element={<ForgotRequestPage kind="password" />} />
        <Route path="/forgot-code" element={<ForgotRequestPage kind="code" />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/reset-code" element={<ResetCodePage />} />
      </Route>

      {/* Authenticated app shell */}
      <Route element={<ProtectedRoute />}>
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="settings" element={<SettingsPage />} />

          <Route element={<RoleRoute roles={['ADMIN']} />}>
            <Route path="permissions" element={<PermissionsPage />} />
          </Route>

          <Route element={<RoleRoute roles={['ADMIN', 'PRINCIPAL']} />}>
            <Route path="approvals" element={<ApprovalCenterPage />} />
          </Route>

          <Route element={<RoleRoute module="USERS" />}>
            <Route path="users" element={<UserListPage />} />
            <Route path="users/import" element={<ImportUsersPage />} />
          </Route>

          <Route element={<RoleRoute module="CLASSES" />}>
            <Route path="classes" element={<ClassListPage />} />
            <Route path="sections" element={<SectionManagerPage />} />
            <Route path="class" element={<MyClassPage />} />
          </Route>

          <Route element={<RoleRoute module="SUBJECTS" />}>
            <Route path="subjects" element={<SubjectManagerPage />} />
          </Route>

          <Route element={<RoleRoute module="ASSIGNMENTS" />}>
            <Route path="assignments" element={<TeacherAssignmentPage />} />
          </Route>

          <Route element={<RoleRoute module="FILES" />}>
            <Route path="files" element={<FileBrowserPage />} />
          </Route>
          <Route element={<RoleRoute module="FILES" action="canWrite" />}>
            <Route path="files/new" element={<ClassworkEditorPage />} />
            <Route path="files/upload" element={<Navigate to="/app/files/new" replace />} />
          </Route>
          <Route element={<RoleRoute module="FILES" action="canModify" />}>
            <Route path="files/:id/edit" element={<ClassworkEditorPage />} />
          </Route>
          <Route element={<RoleRoute module="FILES" />}>
            <Route path="tasks/:id" element={<TaskDetailPage />} />
          </Route>
          <Route element={<RoleRoute module="ATTENDANCE" />}>
            <Route path="attendance" element={<AttendancePage />} />
          </Route>
          <Route element={<RoleRoute module="SUBMISSIONS" />}>
            <Route path="files/:id/submissions" element={<TaskSubmissionsPage />} />
          </Route>

          <Route element={<RoleRoute module="NOTICE" />}>
            <Route path="notices" element={<NoticeListPage />} />
          </Route>
          <Route element={<RoleRoute module="NOTICE" action="canWrite" />}>
            <Route path="notices/new" element={<NoticeEditorPage />} />
          </Route>
          <Route element={<RoleRoute module="NOTICE" action="canModify" />}>
            <Route path="notices/:id/edit" element={<NoticeEditorPage />} />
          </Route>

          <Route element={<RoleRoute module="MARKS" />}>
            <Route path="marks" element={<MarksRoute />} />
            <Route path="performance" element={<PerformancePage />} />
            <Route path="report-cards" element={<ReportCardPage />} />
          </Route>
          <Route element={<RoleRoute module="TIMETABLE" />}>
            <Route path="timetable" element={<TimetablePage />} />
          </Route>
          <Route element={<RoleRoute module="LEAVE" />}>
            <Route path="leave" element={<LeavePage />} />
          </Route>
          <Route element={<RoleRoute module="CLASSES" action="canModify" />}>
            <Route path="rollover" element={<RolloverPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to={status === 'authenticated' ? '/app' : '/login'} replace />} />
    </Routes>
  );
}
